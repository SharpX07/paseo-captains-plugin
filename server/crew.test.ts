// Run with: node --experimental-transform-types --import ./tests/resolve-ts.mjs --test server/crew.test.ts
// (from the repository root). The hook resolves the extensionless imports crew.ts shares with the bundler.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, test } from "node:test";
// @ts-expect-error TS5097: node runs this file directly and needs the extension.
import { latestContract } from "./contracts.ts";
// @ts-expect-error TS5097: node runs this file directly and needs the extension.
import { captainsSettings } from "../shared/settings.ts";
// @ts-expect-error TS5097: node runs this file directly and needs the extension.
import { captainHome, Crew, type PaseoApi, withNotes } from "./crew.ts";
// @ts-expect-error TS5097: node runs this file directly and needs the extension.
import { type Started, start } from "./harness.ts";
// @ts-expect-error TS5097: node runs this file directly and needs the extension.
import { registerHooks } from "./hooks.ts";
// @ts-expect-error TS5097: node runs this file directly and needs the extension.
import { diffFingerprint, diffKeepsApproval, type Verdict } from "./inspector.ts";
import type { Captain, State } from "./state.ts";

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

// Notes and approvals. Each test gets its own harness with real settings, because the Inspector's
// verdict reads them; the file's beforeEach harness refuses settings on purpose.

const notesRoots: string[] = [];
afterEach(() => {
  for (const dir of notesRoots.splice(0)) rmSync(dir, { recursive: true, force: true });
});

async function notesHarness(options: { failSend?: boolean } = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), "captains-notes-"));
  notesRoots.push(dir);
  const ready = await start(dir);
  const db = ready.state!;
  const notesCrew = new Crew({
    started: async () => ready,
    settings: async () => captainsSettings.schema.parse({ root: dir }),
    notifications: { send: async () => undefined } as never,
  });
  const sent: Sent[] = [];
  const paseo = {
    agents: {
      ref: (agentId: string) => ({
        send: async (text: string, opts?: { activeTurnBehavior?: unknown }) => {
          if (options.failSend) throw new Error("daemon down");
          sent.push({ agentId, text, behavior: opts?.activeTurnBehavior });
        },
      }),
    },
  } as unknown as PaseoApi;
  db.insertCaptain({ id: "c1", domain: "web", home: dir });
  db.setCaptainAgent("c1", "agent-c1");
  const capitan = db.captain("c1") as Captain;
  return { crew: notesCrew, state: db, paseo, sent, capitan };
}

function verdict(veredicto: "aprobado" | "rechazado"): Verdict {
  return {
    veredicto,
    resumen: "resumen",
    contrato: [],
    hallazgos:
      veredicto === "rechazado" ? [{ severidad: "bloqueante", archivo: "", detalle: "x" }] : [],
    evidencia: [],
    guia: { grupos: [], acoplamientos: [] },
    auditoria: [],
    dependencias: false,
    por: "inspector",
  } as Verdict;
}

function notesTicket(db: State, id: string) {
  return db.insertTicket({
    id,
    kind: "ticket",
    source: "test",
    title: "Ticket",
    body: "",
    captainId: "c1",
    idempotencyKey: null,
  });
}

async function inspect(veredicto: "aprobado" | "rechazado") {
  const h = await notesHarness();
  const ticket = notesTicket(h.state, "T-9");
  const inspection = h.state.insertInspection(ticket.id);
  // finish is the step that turns a verdict into what the Capitán and Miguel hear.
  await h.crew.inspector["finish"](h.paseo, inspection, ticket, h.capitan, [], verdict(veredicto));
  return h;
}

test("withNotes puts pending notes before the message, oldest first", () => {
  assert.equal(withNotes([], "hola"), "hola");
  assert.equal(
    withNotes(
      [
        { id: 1, text: "uno" },
        { id: 2, text: "dos" },
      ],
      "hola",
    ),
    "[Harness] Notas desde tu último turno:\nuno\ndos\n\nhola",
  );
  assert.equal(
    withNotes([{ id: 1, text: "uno" }], null),
    "[Harness] Notas desde tu último turno:\nuno",
  );
});

test("note does not write to the Capitán; the next tell carries it once", async () => {
  const h = await notesHarness();
  await h.crew.note(h.capitan, "[Inspector] Aprobado T-9");
  assert.deepEqual(h.sent, []);

  await h.crew.tell(h.paseo, h.capitan, "[Buzón] algo");
  await h.crew.tell(h.paseo, h.capitan, "[Buzón] otra cosa");
  assert.deepEqual(h.sent, [
    {
      agentId: "agent-c1",
      text: "[Harness] Notas desde tu último turno:\n[Inspector] Aprobado T-9\n\n[Buzón] algo",
      behavior: "queue",
    },
    { agentId: "agent-c1", text: "[Buzón] otra cosa", behavior: "queue" },
  ]);
});

test("deliverNotes steers pending notes into the running turn, and does nothing without notes", async () => {
  const h = await notesHarness();
  await h.crew.deliverNotes(h.paseo, h.capitan);
  assert.deepEqual(h.sent, []);

  await h.crew.note(h.capitan, "[Inspector] Aprobado T-9");
  await h.crew.deliverNotes(h.paseo, h.capitan);
  await h.crew.deliverNotes(h.paseo, h.capitan);
  assert.deepEqual(h.sent, [
    {
      agentId: "agent-c1",
      text: "[Harness] Notas desde tu último turno:\n[Inspector] Aprobado T-9",
      behavior: "steer",
    },
  ]);
});

test("a failed delivery keeps the notes for the next one", async () => {
  const h = await notesHarness({ failSend: true });
  await h.crew.note(h.capitan, "nota");
  await assert.rejects(h.crew.tell(h.paseo, h.capitan, "aviso"));
  assert.deepEqual(
    h.state.takeCaptainNotes("c1").map((note) => note.text),
    ["nota"],
  );
});

test("an Inspector approval leaves a note and does not wake the Capitán", async () => {
  const h = await inspect("aprobado");
  assert.deepEqual(h.sent, []);
  const notes = h.state.takeCaptainNotes("c1");
  assert.equal(notes.length, 1);
  assert.match(notes[0].text, /^\[Inspector\] Aprobado T-9 \(ronda 1\)/);
  assert.equal(h.state.pendingAsk("T-9", "merge")?.kind, "merge");
});

test("an Inspector rejection wakes the Capitán as before", async () => {
  const h = await inspect("rechazado");
  assert.equal(h.sent.length, 1);
  assert.match(h.sent[0].text, /^\[Inspector\] Rechazado T-9 \(ronda 1\)/);
  assert.equal(h.sent[0].behavior, "queue");
  assert.deepEqual(h.state.takeCaptainNotes("c1"), []);
});

const DIFF = `diff --git a/src/a.ts b/src/a.ts
index 1111111..2222222 100644
--- a/src/a.ts
+++ b/src/a.ts
@@ -10,6 +10,7 @@ export function a() {
   const x = 1;
-  return x;
+  const y = 2;
+  return x + y;
 }
`;

test("diffFingerprint ignores what a rebase moves: blob ids and hunk positions", () => {
  const rebased = DIFF.replace("index 1111111..2222222", "index 3333333..4444444").replace(
    "@@ -10,6 +10,7 @@",
    "@@ -42,6 +42,7 @@",
  );
  assert.equal(diffFingerprint([DIFF]), diffFingerprint([rebased]));
});

test("diffFingerprint changes with a changed line or another PR", () => {
  const edited = DIFF.replace("const y = 2;", "const y = 3;");
  assert.notEqual(diffFingerprint([DIFF]), diffFingerprint([edited]));
  assert.notEqual(diffFingerprint([DIFF]), diffFingerprint([DIFF, DIFF]));
});

async function approvedRound(diffs: string[]) {
  const h = await notesHarness();
  const ticket = notesTicket(h.state, "T-8");
  const inspection = h.state.insertInspection(ticket.id);
  h.state.updateInspection(inspection.id, {
    status: "aprobado",
    heads: ["old-head"],
    diffHash: diffFingerprint(diffs),
  });
  return { ...h, ticket };
}

test("a new head with the same diff keeps the approval, now for the new head", async () => {
  const h = await approvedRound([DIFF]);
  const rebased = DIFF.replace("@@ -10,6 +10,7 @@", "@@ -42,6 +42,7 @@");
  assert.equal(await h.crew.inspector.approvalSurvives(h.ticket, async () => [rebased]), true);
  await h.crew.inspector.moveApproval(h.ticket.id, ["new-head"]);
  assert.deepEqual(await h.crew.inspector.approvedHeads("T-8"), ["new-head"]);
  assert.equal(h.state.latestInspection("T-8")?.round, 1);
});

test("asking whether the approval survives writes nothing, so asking twice answers the same", async () => {
  const h = await approvedRound([DIFF]);
  const rebased = DIFF.replace("@@ -10,6 +10,7 @@", "@@ -42,6 +42,7 @@");
  const before = h.state.latestInspection("T-8");
  const first = await h.crew.inspector.approvalSurvives(h.ticket, async () => [rebased]);
  const second = await h.crew.inspector.approvalSurvives(h.ticket, async () => [rebased]);
  assert.equal(first, true);
  assert.equal(second, first);
  assert.deepEqual(h.state.latestInspection("T-8"), before);
  assert.equal(diffKeepsApproval(before, [rebased]), diffKeepsApproval(before, [rebased]));
});

test("a new head with another diff loses the approval", async () => {
  const h = await approvedRound([DIFF]);
  const edited = DIFF.replace("const y = 2;", "const y = 3;");
  assert.equal(await h.crew.inspector.approvalSurvives(h.ticket, async () => [edited]), false);
  assert.deepEqual(await h.crew.inspector.approvedHeads("T-8"), ["old-head"]);
});

test("a diff that cannot be read loses the approval and writes nothing", async () => {
  const h = await approvedRound([DIFF]);
  const before = h.state.latestInspection("T-8");
  const survives = await h.crew.inspector.approvalSurvives(h.ticket, async () => {
    throw new Error("gh: HTTP 502");
  });
  assert.equal(survives, false);
  assert.deepEqual(h.state.latestInspection("T-8"), before);
});

test("a round approved before diffs were fingerprinted needs a new round", async () => {
  const h = await approvedRound([DIFF]);
  const legacy = h.state.insertInspection(h.ticket.id);
  h.state.updateInspection(legacy.id, { status: "aprobado", heads: ["old-head"] });
  assert.equal(await h.crew.inspector.approvalSurvives(h.ticket, async () => [DIFF]), false);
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

// Usage accounting end to end: Paseo's usage through turnTokens, and the turn.after hook's turnId
// as the row's key.

type Hook = (payload: unknown, context: { paseo: PaseoApi }) => Promise<unknown>;

function turnAfterHook() {
  const hooks: Record<string, Hook> = {};
  const server = {
    addHook: (name: string, hook: Hook) => {
      hooks[name] = hook;
      return () => undefined;
    },
  };
  const vigia = { observe: async () => undefined, flush: async () => undefined };
  registerHooks(server as never, crew, vigia as never, () => undefined);
  return hooks["agent.turn.after"];
}

function usagePaseo(lastUsage: Record<string, number>): PaseoApi {
  return {
    agents: { ref: () => ({ refresh: async () => undefined, lastUsage }) },
  } as unknown as PaseoApi;
}

function usageRows() {
  const db = new DatabaseSync(started.layout.stateFile);
  const rows = db
    .prepare(
      "SELECT agent_id, role, captain_id, input_tokens, fresh_input_tokens, cache_read_tokens, output_tokens, turn_key FROM usage ORDER BY id",
    )
    .all();
  db.close();
  return rows.map((row) => Object.fromEntries(Object.entries(row)));
}

test("a turn's usage lands in fresh and cache_read, keyed by the hook's turnId, once", async () => {
  const hook = turnAfterHook();
  const paseo = usagePaseo({
    inputTokens: 8,
    cachedInputTokens: 41_193,
    outputTokens: 120,
    totalCostUsd: 0.05,
  });
  const turn = {
    agent: {
      id: "inspector-1",
      metadata: { captains: { role: "inspector", captain: "capitan-pagos" } },
    },
    turnId: "t-42",
    outcome: { kind: "completed" },
  };
  await hook(turn, { paseo });
  await hook(turn, { paseo });

  assert.deepEqual(usageRows(), [
    {
      agent_id: "inspector-1",
      role: "inspector",
      captain_id: "capitan-pagos",
      input_tokens: 41_201,
      fresh_input_tokens: 8,
      cache_read_tokens: 41_193,
      output_tokens: 120,
      turn_key: "turn:t-42",
    },
  ]);
});
