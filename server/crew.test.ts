// Run with: node --experimental-transform-types --import ./tests/resolve-ts.mjs --test server/crew.test.ts
// (from the repository root). The hook resolves the extensionless imports crew.ts shares with the bundler.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, test } from "node:test";
// @ts-expect-error TS5097: node runs this file directly and needs the extension.
import { latestContract } from "./contracts.ts";
// @ts-expect-error TS5097: node runs this file directly and needs the extension.
import { captainHome, Crew, type PaseoApi } from "./crew.ts";
// @ts-expect-error TS5097: node runs this file directly and needs the extension.
import { type Started, start } from "./harness.ts";
import type { State } from "./state.ts";
// @ts-expect-error TS5097: node runs this file directly and needs the extension.
import { captainsSettings } from "../shared/settings.ts";

const V1 = {
  scope: { allow: ["src/**"], deny: [] },
  interfaces: ["pay(order)"],
  acceptance: ["Cobra"],
  tests: [],
};
const V2 = { ...V1, interfaces: ["pay(order, currency)"] };

interface Sent {
  agentId: string;
  text: string;
  behavior: unknown;
}

let root = "";
let started: Started;
let state: State;
let crew: Crew;
let local: Sent[];
let station: { agentId: string; text: string }[];

// Only the slice of the Paseo API that amendContract touches: writing to a local agent.
function fakePaseo(failFor: string[] = []): PaseoApi {
  return {
    agents: {
      ref: (agentId: string) => ({
        send: async (text: string, options: { activeTurnBehavior: unknown }) => {
          if (failFor.includes(agentId)) throw new Error("agent gone");
          local.push({ agentId, text, behavior: options.activeTurnBehavior });
        },
      }),
    },
  } as unknown as PaseoApi;
}

function marinero(agentId: string, options: { serverId?: string; ticketId?: string } = {}) {
  state.insertMarinero({
    agentId,
    captainId: "capitan-pagos",
    ticketId: options.ticketId ?? "T-1",
    title: null,
    bodegaDir: path.join(root, "artifacts", agentId),
    serverId: options.serverId ?? null,
  });
}

beforeEach(async () => {
  root = mkdtempSync(path.join(tmpdir(), "captains-crew-"));
  started = await start(root);
  state = started.state!;
  crew = new Crew({
    started: async () => started,
    settings: async () => {
      throw new Error("amendContract must not read settings");
    },
    notifications: { send: async () => undefined } as never,
  });
  local = [];
  station = [];
  // The estación path is Stations.send; here it only records what the Capitán's Marinero gets.
  crew.stations.send = async (
    _paseo: PaseoApi,
    _captain: unknown,
    agentId: string,
    text: string,
  ) => {
    station.push({ agentId, text });
  };
  state.insertCaptain({ id: "capitan-pagos", domain: "pagos", home: root });
  state.insertCaptain({ id: "capitan-otro", domain: "otro", home: root });
  state.insertTicket({
    id: "T-1",
    kind: "ticket",
    source: "manual",
    title: "Cobros",
    body: "",
    captainId: "capitan-pagos",
    idempotencyKey: null,
  });
});
afterEach(() => {
  state.close();
  rmSync(root, { recursive: true, force: true });
});

const captain = () => state.captain("capitan-pagos")!;
const amend = (paseo = fakePaseo()) =>
  crew.amendContract(paseo, {
    captain: captain(),
    ticketId: "T-1",
    body: V2,
    reason: "Hace falta la moneda",
  });

test("amendContract freezes v2, writes the CHANGELOG and commits both", async () => {
  await crew.freezeContract({ captain: captain(), ticketId: "T-1", body: V1 });
  const result = await amend();
  assert.equal(result.version, 2);
  assert.equal(result.relative, "contracts/T-1/contract.v2.json");

  const bitacora = started.layout.bitacora;
  assert.deepEqual((await latestContract(bitacora, "T-1"))?.interfaces, V2.interfaces);
  const changelog = readFileSync(path.join(bitacora, "contracts/T-1/CHANGELOG.md"), "utf8");
  assert.match(changelog, /## v1 · /);
  assert.match(
    changelog,
    /## v2 · \d{4}-\d{2}-\d{2}\n\nCapitán: capitan-pagos\. Motivo: Hace falta la moneda/,
  );
  assert.match(changelog, /\+ interfaz: pay\(order, currency\)/);
  const log = execFileSync("git", ["log", "-1", "--format=%s", "--name-only"], {
    cwd: bitacora,
    encoding: "utf8",
  });
  assert.match(log, /capitan-pagos: enmienda contracts\/T-1\/contract\.v2\.json/);
  assert.match(log, /contracts\/T-1\/CHANGELOG\.md/);
});

test("amendContract tells only the working Marineros and lists the idle ones", async () => {
  await crew.freezeContract({ captain: captain(), ticketId: "T-1", body: V1 });
  marinero("m-local");
  marinero("m-estacion", { serverId: "srv-vm1" });
  marinero("m-hecho");
  state.updateMarinero("m-hecho", { status: "hecho" });
  marinero("m-archivado");
  state.archiveMarinero("m-archivado", new Date().toISOString());
  marinero("m-otro-ticket", { ticketId: "T-2" });

  const result = await amend();

  assert.deepEqual(result.notified, ["m-local", "m-estacion"]);
  assert.deepEqual(result.idle, ["m-hecho"]);
  assert.deepEqual(result.failed, []);
  assert.deepEqual(
    local.map((item) => [item.agentId, item.behavior]),
    [["m-local", "queue"]],
  );
  assert.deepEqual(
    station.map((item) => item.agentId),
    ["m-estacion"],
  );
  for (const text of [local[0].text, station[0].text]) {
    assert.match(text, /^\[Contrato\] .*v2 de T-1.*Motivo: Hace falta la moneda/);
    assert.match(text, /\+ interfaces: pay\(order, currency\)/);
  }
});

test("a Marinero that cannot be reached is listed as failed and the version stays frozen", async () => {
  await crew.freezeContract({ captain: captain(), ticketId: "T-1", body: V1 });
  marinero("m-caido");
  const result = await amend(fakePaseo(["m-caido"]));
  assert.deepEqual(result.notified, []);
  assert.deepEqual(result.failed, ["m-caido"]);
  assert.equal((await latestContract(started.layout.bitacora, "T-1"))?.version, 2);
});

test("an amendment without v1 freezes nothing and tells no one", async () => {
  marinero("m-local");
  await assert.rejects(amend(), /no tiene contrato: congela la v1/);
  assert.equal(await latestContract(started.layout.bitacora, "T-1"), null);
  assert.deepEqual(local, []);
});

// A Crew that can create Capitanes: real settings, no provider profiles to patch, and a Paseo
// that records the agents it is asked to create.
function creatingCrew() {
  const created: { cwd: string; title: string }[] = [];
  const sent: { agentId: string; text: string }[] = [];
  const creator = new Crew({
    started: async () => started,
    settings: async () => captainsSettings.schema.parse({}),
    notifications: { send: async () => undefined } as never,
  });
  creator.ensureProfiles = async () => undefined;
  const paseo = {
    agents: {
      create: async (options: { cwd: string; title: string }) => {
        created.push({ cwd: options.cwd, title: options.title });
        return { id: `agent-${created.length}` };
      },
      ref: (agentId: string) => ({
        send: async (text: string) => {
          sent.push({ agentId, text });
        },
      }),
    },
  } as unknown as PaseoApi;
  return { creator, paseo, created, sent };
}

test("createCaptain without a repo makes its folder, not a git repo, and starts its agent there", async () => {
  const { creator, paseo, created } = creatingCrew();
  const made = await creator.createCaptain(paseo, { id: "capitan-envios", domain: "envios" });

  const home = captainHome(root, "capitan-envios");
  assert.equal(home, path.join(root, "capitanes", "capitan-envios"));
  assert.equal(made.home, home);
  assert.ok(statSync(home).isDirectory());
  assert.equal(existsSync(path.join(home, ".git")), false);
  assert.deepEqual(created, [{ cwd: home, title: "Capitán capitan-envios" }]);
  assert.equal(made.agentId, "agent-1");
  const digest = readFileSync(
    path.join(started.layout.bitacora, "domains/envios/digest.md"),
    "utf8",
  );
  assert.doesNotMatch(digest, /Repo:/);
});

test("COMPAT(captain-repo): a repo an older client still sends is ignored", async () => {
  const { creator, paseo, created } = creatingCrew();
  const input = { id: "capitan-viejo", domain: "viejo", repo: "/srv/no-existe" };
  const made = await creator.createCaptain(paseo, input);
  assert.equal(made.home, captainHome(root, "capitan-viejo"));
  assert.equal(created[0].cwd, made.home);
});

test("a Capitán created with a repo keeps it as its folder and is still woken", async () => {
  // capitan-pagos was stored with a repo path, as Capitanes were before they had a home.
  state.setCaptainAgent("capitan-pagos", "agent-pagos");
  const { creator, paseo, sent } = creatingCrew();
  const stored = state.captain("capitan-pagos")!;
  assert.equal(stored.home, root);
  await creator.tell(paseo, stored, "[Vigía] Latido");
  assert.deepEqual(sent, [{ agentId: "agent-pagos", text: "[Vigía] Latido" }]);
});
