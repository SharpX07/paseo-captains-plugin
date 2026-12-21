import assert from "node:assert/strict";
import { test } from "node:test";
// @ts-expect-error TS5097: node runs this file directly and needs the extension.
import { crewSummary, crewTone, liveState } from "./crew-state.ts";

const local = (status: string, permissions = 0) => ({
  status: "trabajando",
  live: { status, permissions },
});

test("liveState: Paseo's view, permissions first", () => {
  assert.equal(liveState(local("running")).bucket, "trabajando");
  assert.equal(liveState(local("running", 1)).label, "Pide permiso");
  assert.equal(liveState(local("error")).bucket, "error");
  assert.equal(liveState(local("idle")).active, false);
});

test("liveState: a station Marinero without a live view follows the harness record", () => {
  const station = { status: "trabajando", serverId: "s1", live: null };
  assert.equal(liveState(station).label, "Trabajando en estación");
  assert.equal(liveState({ ...station, status: "hecho" }).active, false);
  assert.equal(liveState({ status: "hecho", live: null }).bucket, "error");
});

test("crewSummary and crewTone: counts by urgency", () => {
  const crew = [local("running"), local("running"), local("running", 1)];
  assert.equal(crewSummary(crew), "3 Marineros · 1 pide permiso · 2 trabajando");
  assert.equal(crewTone(crew), "warning");
  assert.equal(crewSummary([local("idle")]), "1 Marinero · 1 en espera");
  assert.equal(crewTone([local("idle")]), "neutral");
});
