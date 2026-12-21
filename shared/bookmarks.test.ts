import assert from "node:assert/strict";
import { test } from "node:test";
import {
  type Bookmark,
  excerptOf,
  findNeedle,
  quoteMessage,
  searchBookmarks,
  setBookmark,
  // @ts-expect-error TS5097: node runs this file directly and needs the extension.
} from "./bookmarks.ts";

const mark = (rowKey: string, excerpt: string, captainId = "fork"): Bookmark => ({
  captainId,
  rowKey,
  from: "captain",
  at: "2026-12-21T10:00:00.000Z",
  excerpt,
  savedAt: "2026-12-21T10:05:00.000Z",
});

test("setBookmark saves newest first, once, and removes", () => {
  const one = setBookmark([], mark("1", "uno"), true);
  const two = setBookmark(one, mark("2", "dos"), true);
  assert.deepEqual(
    two.map((entry: Bookmark) => entry.rowKey),
    ["2", "1"],
  );
  assert.equal(setBookmark(two, mark("1", "uno"), true).length, 2);
  assert.deepEqual(
    setBookmark(two, mark("2", "dos"), false).map((entry: Bookmark) => entry.rowKey),
    ["1"],
  );
});

test("searchBookmarks keeps one Capitán and ignores case and accents", () => {
  const entries = [mark("1", "Revisión del PR"), mark("2", "otra cosa"), mark("3", "pr", "otro")];
  assert.deepEqual(
    searchBookmarks(entries, "fork", "revision").map((entry: Bookmark) => entry.rowKey),
    ["1"],
  );
  assert.equal(searchBookmarks(entries, "fork", "  ").length, 2);
});

test("excerptOf trims and shortens; findNeedle takes the first line; quoteMessage quotes every line", () => {
  assert.equal(excerptOf("  a\n\nb  "), "a\n\nb");
  assert.equal(excerptOf("x".repeat(300)).length, 200);
  assert.equal(findNeedle("\n  Primera línea  \nsegunda"), "Primera línea");
  assert.equal(
    quoteMessage("hola\n\nmundo", "captain"),
    "> El Capitán dijo:\n> hola\n>\n> mundo\n\n",
  );
  assert.equal(quoteMessage("  ", "miguel"), "");
});
