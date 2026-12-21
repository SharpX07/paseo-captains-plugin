// Run with: node --experimental-transform-types --test server/state.test.ts (State uses a
// parameter property, which plain type stripping does not support).
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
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
