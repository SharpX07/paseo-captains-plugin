// Run with: node --experimental-transform-types --import ./tests/resolve-ts.mjs --test server/stations.test.ts
// (from captains/plugin).
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, test } from "node:test";
// @ts-expect-error TS5097: node runs this file directly and needs the extension.
import { captainsSettings } from "../shared/settings.ts";
// @ts-expect-error TS5097: node runs this file directly and needs the extension.
import { Crew, type PaseoApi } from "./crew.ts";
// @ts-expect-error TS5097: node runs this file directly and needs the extension.
import { stationCwd } from "./stations.ts";
// @ts-expect-error TS5097: node runs this file directly and needs the extension.
import { type Started, start } from "./harness.ts";
import type { State } from "./state.ts";

const AGENT = "m-estacion";

let root = "";
let started: Started;
let state: State;
let crew: Crew;
let told: string[];

// A station whose Marinero finished its turn. The provider reports no cost total, so only the
// turn's identity can keep a second conclusion from recording it again.
function fakePaseo(): PaseoApi {
  const snapshot = {
    status: "idle",
    metadata: {},
    lastUserMessageAt: new Date(Date.now() + 60_000).toISOString(),
  };
  const station = {
    agents: {
      ref: () => ({
        refresh: async () => {
          // Lets the other conclusion run while this one waits on the station.
          await new Promise((resolve) => setTimeout(resolve, 10));
          return { agent: snapshot };
        },
        lastUsage: { inputTokens: 5, cachedInputTokens: 1_000, outputTokens: 50 },
        waitForFinish: async () => ({
          status: "idle",
          final: snapshot,
          error: null,
          lastMessage: "listo",
        }),
      }),
    },
  };
  return {
    hosts: { client: async () => station },
    agents: {
      ref: () => ({
        send: async (text: string) => {
          told.push(text);
        },
      }),
    },
  } as unknown as PaseoApi;
}

const conclude = (paseo: PaseoApi) => crew.stations["conclude"](paseo, AGENT, null);

function usageRows() {
  return state.usageSince("1970-01-01T00:00:00.000Z");
}

beforeEach(async () => {
  root = mkdtempSync(path.join(tmpdir(), "captains-stations-"));
  started = await start(root);
  state = started.state!;
  crew = new Crew({
    started: async () => started,
    settings: async () => captainsSettings.schema.parse({ root }),
    notifications: { send: async () => undefined } as never,
  });
  told = [];
  state.insertCaptain({ id: "c1", domain: "web", home: root });
  state.setCaptainAgent("c1", "agent-c1");
  const bodegaDir = path.join(root, "artifacts", AGENT);
  mkdirSync(bodegaDir, { recursive: true });
  state.insertMarinero({
    agentId: AGENT,
    captainId: "c1",
    ticketId: "T-1",
    title: null,
    bodegaDir,
    serverId: "srv-vm1",
  });
  state.startStationTurn(AGENT);
});
afterEach(() => {
  state.close();
  rmSync(root, { recursive: true, force: true });
});

test("conclude records the turn of a Marinero that already reported", async () => {
  state.updateMarinero(AGENT, { status: "hecho" });
  assert.equal(await conclude(fakePaseo()), "done");
  const [row] = usageRows();
  assert.equal(row.turns, 1);
  assert.equal(row.inputTokens, 1_005);
  assert.equal(row.outputTokens, 50);
  // A Marinero that already reported is not reported again.
  assert.deepEqual(told, []);
});

test("two conclusions of the same turn without a cost total record it once", async () => {
  const paseo = fakePaseo();
  // The first takes the whole path; the second finds it concluding and only records.
  assert.deepEqual(await Promise.all([conclude(paseo), conclude(paseo)]), ["done", "done"]);
  assert.equal(usageRows()[0].turns, 1);
  assert.equal(told.length, 1);
  assert.match(told[0], /^\[Estación\] Marinero m-estaci \(T-1\)/);
});

test("the next turn the plugin sends is recorded as another row", async () => {
  state.updateMarinero(AGENT, { status: "hecho" });
  await conclude(fakePaseo());
  // turn_at has millisecond precision; make sure the new turn gets another stamp.
  await new Promise((resolve) => setTimeout(resolve, 5));
  state.startStationTurn(AGENT);
  state.updateMarinero(AGENT, { status: "hecho" });
  await conclude(fakePaseo());
  assert.equal(usageRows()[0].turns, 2);
});

test("the Capitán names the repo of a station Marinero", () => {
  // With the estación's root, owner/repo and a path both land in <root>/<repo folder name>.
  assert.equal(stationCwd("/srv/repos", "SharpX07/pagos"), "/srv/repos/pagos");
  assert.equal(stationCwd("/srv/repos", "/home/miguel/pagos/"), "/srv/repos/pagos");
  // Without it, only the clone's path on the estación says where to work.
  assert.equal(stationCwd(null, "/home/miguel/pagos"), "/home/miguel/pagos");
  assert.throws(() => stationCwd(null, "SharpX07/pagos"), /captains\.root/);
});
