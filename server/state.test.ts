// Run with: node --experimental-transform-types --test server/state.test.ts (State uses a
// parameter property, which plain type stripping does not support).
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { after as afterAll, test } from "node:test";
// @ts-expect-error TS5097: node runs this file directly and needs the extension.
import { type AskKind, RETIRED_CONTRACT_ANSWER, State } from "./state.ts";

const ask = (state: State, kind: string) =>
  state.insertAsk({
    captainId: null,
    ticketId: null,
    kind: kind as AskKind,
    question: "¿Apruebas el contrato v2 de T-1?",
    context: null,
    options: ["Aprobar", "Rechazar"],
    recommendation: null,
    defaultOption: null,
    urgent: false,
    expiresAt: null,
    proposal: { body: {}, reason: "más alcance" },
  });

test("COMPAT(contract_propose): a pending amendment ask is retired when the state opens", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "captains-state-"));
  try {
    const file = path.join(dir, "captains.db");
    const before = new State(file);
    // An amendment ask an older plugin left waiting for Miguel, next to an unrelated one.
    const amendment = ask(before, "contrato").id;
    const other = ask(before, "decision_producto").id;
    before.close();

    const after = new State(file);
    const retired = after.ask(amendment);
    assert.equal(retired?.status, "retirada");
    assert.equal(retired?.answer, RETIRED_CONTRACT_ANSWER);
    assert.ok(retired?.answeredAt);
    assert.equal(after.ask(other)?.status, "pendiente");
    // Answering it later finds nothing to approve.
    assert.equal(after.closeAsk(amendment, "respondida", "Aprobar"), null);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

const dirs: string[] = [];
afterAll(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

function freshFile(): string {
  const dir = mkdtempSync(path.join(tmpdir(), "captains-state-"));
  dirs.push(dir);
  return path.join(dir, "harness.sqlite");
}

function turn(agentId: string, totalCostUsd: number | null, turnKey: string | null = null) {
  return {
    agentId,
    role: "marinero",
    captainId: null,
    inputTokens: 1_010,
    outputTokens: 20,
    totalCostUsd,
    freshInputTokens: 10,
    cacheReadTokens: 1_000,
    turnKey,
  };
}

function usageRows(file: string) {
  const db = new DatabaseSync(file);
  const rows = db
    .prepare(
      "SELECT input_tokens, fresh_input_tokens, cache_read_tokens, cache_creation_tokens, cost_usd FROM usage ORDER BY id",
    )
    .all();
  db.close();
  return rows.map((row) => Object.fromEntries(Object.entries(row)));
}

test("an existing database gains the usage columns without losing rows", () => {
  const file = freshFile();
  new State(file).close();
  // Roll the file back to the version before this change, with a usage row written then.
  const db = new DatabaseSync(file);
  const version = (db.prepare("PRAGMA user_version").get() as { user_version: number })
    .user_version;
  db.exec(`
    ALTER TABLE usage DROP COLUMN fresh_input_tokens;
    ALTER TABLE usage DROP COLUMN cache_read_tokens;
    ALTER TABLE usage DROP COLUMN cache_creation_tokens;
    DROP INDEX usage_by_turn;
    ALTER TABLE usage DROP COLUMN turn_key;
    PRAGMA user_version = ${version - 1};
    INSERT INTO usage (agent_id, role, at, input_tokens, output_tokens, cost_usd)
      VALUES ('old', 'capitan', '2026-12-20T00:00:00.000Z', 500, 5, 0.1);
  `);
  db.close();

  const state = new State(file);
  assert.equal(state.schemaVersion, version);
  state.close();
  assert.deepEqual(usageRows(file), [
    {
      input_tokens: 500,
      fresh_input_tokens: 0,
      cache_read_tokens: 0,
      cache_creation_tokens: 0,
      cost_usd: 0.1,
    },
  ]);
});

test("recordTurn keeps the input parts in their own columns", () => {
  const file = freshFile();
  const state = new State(file);
  assert.equal(state.recordTurn(turn("a1", 0.5)), 0.5);
  state.close();
  assert.deepEqual(usageRows(file), [
    {
      input_tokens: 1_010,
      fresh_input_tokens: 10,
      cache_read_tokens: 1_000,
      cache_creation_tokens: 0,
      cost_usd: 0.5,
    },
  ]);
});

test("recordTurn records a turn seen twice once, by its key, and the next by its difference", () => {
  const file = freshFile();
  const state = new State(file);
  assert.equal(state.recordTurn(turn("a1", 0.5, "turn:1")), 0.5);
  assert.equal(state.recordTurn(turn("a1", 0.5, "turn:1")), 0);
  assert.equal(state.recordTurn(turn("a1", 0.75, "turn:2")), 0.25);
  // The same key on another agent is another turn.
  assert.equal(state.recordTurn(turn("a2", 0.1, "turn:1")), 0.1);
  state.close();
  assert.deepEqual(
    usageRows(file).map((row) => row.cost_usd),
    [0.5, 0.25, 0.1],
  );
});

test("recordTurn without a cost total records a keyed turn once", () => {
  const file = freshFile();
  const state = new State(file);
  state.recordTurn(turn("a1", null, "station:2026-12-21T08:00:00.000Z"));
  state.recordTurn(turn("a1", null, "station:2026-12-21T08:00:00.000Z"));
  state.close();
  assert.equal(usageRows(file).length, 1);
});

test("recordTurn keeps every turn of a provider whose cost total never changes", () => {
  const file = freshFile();
  const state = new State(file);
  state.recordTurn(turn("a1", 0, "turn:1"));
  state.recordTurn(turn("a1", 0, "turn:2"));
  state.recordTurn(turn("a1", 0, "turn:3"));
  // A caller with no turn identity is not deduplicated either.
  state.recordTurn(turn("a1", 0, null));
  state.recordTurn(turn("a1", 0, null));
  state.close();
  assert.equal(usageRows(file).length, 5);
});

test("captain notes are taken once, oldest first, and can be put back", () => {
  const state = new State(freshFile());
  state.insertCaptain({ id: "c1", domain: "web", home: "/repo" });
  state.insertCaptain({ id: "c2", domain: "api", home: "/repo" });
  state.insertCaptainNote("c1", "primera");
  state.insertCaptainNote("c1", "segunda");
  state.insertCaptainNote("c2", "otra");

  const taken = state.takeCaptainNotes("c1");
  assert.deepEqual(
    taken.map((note) => note.text),
    ["primera", "segunda"],
  );
  assert.deepEqual(state.takeCaptainNotes("c1"), []);

  state.returnCaptainNotes(taken.map((note) => note.id));
  assert.deepEqual(
    state.takeCaptainNotes("c1").map((note) => note.text),
    ["primera", "segunda"],
  );
  assert.deepEqual(
    state.takeCaptainNotes("c2").map((note) => note.text),
    ["otra"],
  );
  state.close();
});

test("COMPAT(captain-repo): a Capitán row stored with a repo is read as its home, without a migration", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "captains-state-"));
  try {
    const file = path.join(dir, "captains.db");
    const before = new State(file);
    const version = before.schemaVersion;
    before.close();
    // The row an older plugin wrote when a Capitán had a repo.
    const db = new DatabaseSync(file);
    db.prepare(
      "INSERT INTO captains (id, domain, repo, agent_id, created_at) VALUES (?, ?, ?, ?, ?)",
    ).run("capitan-pagos", "pagos", "/srv/pagos", "agent-1", "2026-01-01T00:00:00.000Z");
    db.close();

    const after = new State(file);
    assert.equal(after.schemaVersion, version);
    const captain = after.captain("capitan-pagos");
    assert.equal(captain?.home, "/srv/pagos");
    assert.equal(captain?.agentId, "agent-1");
    after.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
