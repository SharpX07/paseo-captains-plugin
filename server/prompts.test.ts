import assert from "node:assert/strict";
import { test } from "node:test";
// Run with: node --experimental-transform-types --import ./tests/resolve-ts.mjs --test server/prompts.test.ts
// @ts-expect-error TS5097: node runs this file directly and needs the extension.
import { captainPrompt } from "./prompts.ts";
import type { Captain } from "./state.ts";

const input = {
  captain: { id: "c1", domain: "pagos", home: "/tmp/c1" } as Captain,
  bitacora: "/tmp/bitacora",
  bodega: "/tmp/bodega",
  wake: "native" as const,
  maxPrLines: 500,
};

test("on claude the Capitán launches Marineros in bypassPermissions", () => {
  const prompt = captainPrompt({
    ...input,
    marineroModel: "claude-sonnet-5-5",
    marineroMode: "bypassPermissions",
  });
  assert.match(prompt, /provider "captains-marinero\/claude-sonnet-5-5"/);
  assert.match(prompt, /settings \{"modeId": "bypassPermissions"\} \(el harness fija ese modo\)/);
});

test("on codex the Capitán is told codex's unattended mode", () => {
  const prompt = captainPrompt({ ...input, marineroModel: "gpt-5.4", marineroMode: "full-access" });
  assert.match(prompt, /provider "captains-marinero\/gpt-5\.4"/);
  assert.match(prompt, /settings \{"modeId": "full-access"\}/);
  assert.doesNotMatch(prompt, /bypassPermissions/);
});

test("a provider without an unattended mode gets no modeId", () => {
  const prompt = captainPrompt({ ...input, marineroModel: "anthropic/claude-x" });
  assert.doesNotMatch(prompt, /modeId/);
});
