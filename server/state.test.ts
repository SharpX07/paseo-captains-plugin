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
