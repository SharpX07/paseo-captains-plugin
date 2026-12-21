import assert from "node:assert/strict";
import { test } from "node:test";
// @ts-expect-error TS5097: node runs this file directly and needs the extension.
import { composerShortcut, nextMode } from "./composer-keys.ts";

test("composerShortcut: Mod+/ is the model, Shift+Tab the mode", () => {
  assert.equal(composerShortcut("/", false, true), "model");
  assert.equal(composerShortcut("Tab", true, false), "mode");
  assert.equal(composerShortcut("Tab", false, false), null);
  assert.equal(composerShortcut("/", true, true), null);
});

test("nextMode wraps and starts from the first", () => {
  const modes = [{ value: "plan" }, { value: "default" }, { value: "bypass" }];
  assert.equal(nextMode(modes, "default"), "bypass");
  assert.equal(nextMode(modes, "bypass"), "plan");
  assert.equal(nextMode(modes, "unknown"), "plan");
  assert.equal(nextMode([], "plan"), null);
});
