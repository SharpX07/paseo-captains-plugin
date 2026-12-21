import assert from "node:assert/strict";
import { test } from "node:test";
// Run with: node --experimental-transform-types --import ./tests/resolve-ts.mjs --test client/model-groups.test.ts
// @ts-expect-error TS5097: node runs this file directly and needs the extension.
import { groupModels } from "./model-groups.ts";

const MODELS = [
  { id: "claude-opus-5-5", label: "Opus 5.5", description: "Most capable" },
  { id: "claude-sonnet-5-5", label: "Sonnet 5.5", description: "Balanced" },
  { id: "opus", label: "opus", aliases: ["default"] },
  { id: "claude-opus-5", label: "Opus 5", legacy: true },
  { id: "claude-fable-5-1", label: "Fable 5.1", legacy: true, description: "Fast drafts" },
  { id: "claude-opus-4-8", label: "Opus 4.8", legacy: true, aliases: ["opus-4.8"] },
  { id: "internal-only", label: "Internal", isSelectable: false },
  { id: "hidden-legacy", label: "Hidden", legacy: true, isSelectable: false },
];

const ids = (models: readonly { id: string }[]) => models.map((model) => model.id);

test("current models come first and legacy ones apart, in the catalogue's order", () => {
  const groups = groupModels(MODELS, "", "claude-opus-5-5");
  assert.deepEqual(ids(groups.current), ["claude-opus-5-5", "claude-sonnet-5-5", "opus"]);
  assert.deepEqual(ids(groups.legacy), ["claude-opus-5", "claude-fable-5-1", "claude-opus-4-8"]);
});

test("models that are not selectable are never offered", () => {
  const groups = groupModels(MODELS, "", null);
  const all = new Set([...ids(groups.current), ...ids(groups.legacy)]);
  assert.ok(!all.has("internal-only"));
  assert.ok(!all.has("hidden-legacy"));
});

test("the search matches label, id and description in both groups, ignoring case", () => {
  assert.deepEqual(ids(groupModels(MODELS, "OPUS", null).current), ["claude-opus-5-5", "opus"]);
  assert.deepEqual(ids(groupModels(MODELS, "OPUS", null).legacy), [
    "claude-opus-5",
    "claude-opus-4-8",
  ]);
  const byId = groupModels(MODELS, "fable-5-1", null);
  assert.deepEqual(ids(byId.legacy), ["claude-fable-5-1"]);
  assert.deepEqual(byId.current, []);
  assert.deepEqual(ids(groupModels(MODELS, "  balanced ", null).current), ["claude-sonnet-5-5"]);
  assert.deepEqual(ids(groupModels(MODELS, "fast DRAFTS", null).legacy), ["claude-fable-5-1"]);
});

test("a search with no match leaves both groups empty", () => {
  const groups = groupModels(MODELS, "gpt", null);
  assert.deepEqual(groups.current, []);
  assert.deepEqual(groups.legacy, []);
});

test("the legacy group starts open only when the active model is legacy", () => {
  assert.equal(groupModels(MODELS, "", "claude-opus-5").legacyOpen, true);
  assert.equal(groupModels(MODELS, "", "opus-4.8").legacyOpen, true);
  assert.equal(groupModels(MODELS, "", "claude-opus-5-5").legacyOpen, false);
  assert.equal(groupModels(MODELS, "", "default").legacyOpen, false);
  assert.equal(groupModels(MODELS, "", null).legacyOpen, false);
  assert.equal(groupModels(MODELS, "", "hidden-legacy").legacyOpen, false);
});

test("the legacy group stays open for a legacy active model even when the search hides it", () => {
  assert.equal(groupModels(MODELS, "sonnet", "claude-opus-5").legacyOpen, true);
});
