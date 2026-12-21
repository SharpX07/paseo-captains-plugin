import assert from "node:assert/strict";
import { test } from "node:test";
import {
  contextUsage,
  formatSessionCost,
  formatTokenCount,
  meterLines,
  meterTone,
  ringRotations,
  // @ts-expect-error TS5097: node runs this file directly and needs the extension.
} from "./context-model.ts";

test("contextUsage: a reading needs a positive max and a non-negative used", () => {
  assert.equal(contextUsage(null), null);
  assert.equal(contextUsage({ contextWindowMaxTokens: 0, contextWindowUsedTokens: 1 }), null);
  assert.equal(contextUsage({ contextWindowMaxTokens: 10, contextWindowUsedTokens: -1 }), null);
  assert.deepEqual(contextUsage({ contextWindowMaxTokens: 200, contextWindowUsedTokens: 50 }), {
    percent: 25,
    used: 50,
    max: 200,
    costUsd: null,
  });
});

test("meterTone: muted, warning from 70 %, danger above 90 %", () => {
  assert.equal(meterTone(69), "normal");
  assert.equal(meterTone(70), "warning");
  assert.equal(meterTone(90), "warning");
  assert.equal(meterTone(91), "danger");
});

test("formatters: tokens and cost", () => {
  assert.equal(formatTokenCount(950), "950");
  assert.equal(formatTokenCount(152_400), "152k");
  assert.equal(formatTokenCount(1_000_000), "1m");
  assert.equal(formatSessionCost(0), null);
  assert.equal(formatSessionCost(0.004), "US$0.0040");
  assert.equal(formatSessionCost(1.5), "US$1.50");
});

test("meterLines: cost only when known", () => {
  const usage = { percent: 76.2, used: 152_400, max: 200_000, costUsd: null };
  assert.deepEqual(meterLines(usage), ["76 % del contexto usado", "152k de 200k tokens"]);
  assert.equal(meterLines({ ...usage, costUsd: 2 }).at(-1), "Costo de la sesión: US$2.00");
});

test("ringRotations: the left half only past 50 %", () => {
  assert.deepEqual(ringRotations(0), { right: 225, left: null });
  assert.deepEqual(ringRotations(50), { right: 405, left: null });
  assert.deepEqual(ringRotations(100), { right: 405, left: 225 });
});
