import assert from "node:assert/strict";
import { test } from "node:test";
// @ts-expect-error TS5097: node runs this file directly and needs the extension.
import { foreignHosts, pushBody, serverIdAllowed, stationFleetError } from "./fleet.ts";

const station = (fleet: string | null) => ({ label: "vm1", fleet });
const S = { "captains.station": "true" };
const host = (label: string, metadata: Record<string, string> = {}) => ({ label, metadata });

test("stationFleetError: without fleet.name nothing is checked", () => {
  assert.equal(stationFleetError(undefined, station(null)), null);
  assert.equal(stationFleetError(undefined, station("home")), null);
});

test("stationFleetError: with fleet.name the station must match", () => {
  assert.equal(stationFleetError("work", station("work")), null);
  assert.match(stationFleetError("work", station(null)) ?? "", /no declara flota/);
  assert.match(stationFleetError("work", station("home")) ?? "", /flota «home»/);
});

test("foreignHosts: without fleet.name only non-stations are flagged", () => {
  assert.deepEqual(
    foreignHosts(undefined, [host("a", S), host("b", { ...S, "captains.fleet": "x" })]),
    [],
  );
  const found = foreignHosts(undefined, [host("pc")]);
  assert.equal(found.length, 1);
  assert.equal(found[0].severity, "warning");
});

test("foreignHosts: with fleet.name other fleets are danger, undeclared is warning", () => {
  assert.deepEqual(foreignHosts("work", [host("a", { ...S, "captains.fleet": "work" })]), []);
  assert.equal(
    foreignHosts("work", [host("o", { ...S, "captains.fleet": "home" })])[0].severity,
    "danger",
  );
  assert.equal(foreignHosts("work", [host("n", S)])[0].severity, "warning");
  assert.equal(foreignHosts("work", [host("pc")])[0].severity, "warning");
});

test("pushBody hides the text only with hideBody", () => {
  assert.equal(pushBody(true, "generic", "secret question"), "generic");
  assert.equal(pushBody(false, "generic", "secret question"), "secret question");
});

test("serverIdAllowed: omitted means this host, otherwise a fleet station", () => {
  assert.equal(serverIdAllowed(undefined, []), true);
  assert.equal(serverIdAllowed("a", ["a", "b"]), true);
  assert.equal(serverIdAllowed("c", ["a", "b"]), false);
  assert.equal(serverIdAllowed("a", []), false);
});
