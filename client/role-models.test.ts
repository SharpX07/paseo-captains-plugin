import assert from "node:assert/strict";
import { test } from "node:test";
// Run with: node --experimental-transform-types --import ./tests/resolve-ts.mjs --test client/role-models.test.ts
import {
  allowedWithin,
  modelAfterProviderChange,
  modelChoices,
  providerChoices,
  // @ts-expect-error TS5097: node runs this file directly and needs the extension.
} from "./role-models.ts";

const ENTRIES = [
  { provider: "claude", label: "Claude", enabled: true, status: "ready" },
  { provider: "codex", label: "Codex", enabled: false, status: "unavailable" },
  { provider: "opencode", label: "OpenCode", enabled: true, status: "ready" },
  { provider: "mistral-vibe", label: "Mistral Vibe", enabled: true, status: "error" },
  { provider: "captains-marinero", label: "Marinero (Capitanes)", enabled: true, status: "ready" },
];
const AVAILABLE = [
  { provider: "claude", available: true },
  { provider: "opencode", available: true },
  { provider: "mistral-vibe", available: false },
  { provider: "captains-marinero", available: true },
];

test("only available and enabled providers are offered, never the harness profiles", () => {
  assert.deepEqual(providerChoices(ENTRIES, AVAILABLE, "claude"), [
    { value: "claude", label: "Claude" },
    { value: "opencode", label: "OpenCode" },
  ]);
});

test("a saved provider the host no longer offers stays listed", () => {
  const options = providerChoices(ENTRIES, AVAILABLE, "codex");
  assert.deepEqual(options.at(-1), { value: "codex", label: "codex (no disponible)" });
});

const CODEX_MODELS = [
  { id: "gpt-5.4", label: "GPT-5.4", isDefault: true },
  { id: "gpt-5.4-mini", label: "GPT-5.4 mini" },
  { id: "gpt-4", label: "GPT-4", legacy: true },
];

test("a role's models are its provider's selectable ones", () => {
  assert.deepEqual(
    modelChoices(CODEX_MODELS, "gpt-5.4").map((option) => option.value),
    ["gpt-5.4", "gpt-5.4-mini"],
  );
});

test("changing provider replaces a model the new provider lacks", () => {
  assert.equal(modelAfterProviderChange(CODEX_MODELS, "claude-sonnet-5-5"), "gpt-5.4");
  assert.equal(modelAfterProviderChange(CODEX_MODELS, "gpt-5.4-mini"), "gpt-5.4-mini");
  assert.equal(modelAfterProviderChange([{ id: "a", label: "A" }], "x"), "a");
  assert.equal(modelAfterProviderChange([], "x"), null);
});

test("the Marineros' allowed models keep only those of the Marinero's provider", () => {
  assert.deepEqual(allowedWithin(["claude-sonnet-5-5", "gpt-5.4-mini"], CODEX_MODELS), [
    "gpt-5.4-mini",
  ]);
});
