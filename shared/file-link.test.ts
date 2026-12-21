import assert from "node:assert/strict";
import { test } from "node:test";
import {
  locateIn,
  normalizePath,
  parseFileLink,
  // @ts-expect-error TS5097: node runs this file directly and needs the extension.
} from "./file-link.ts";

const REPO = "/home/m/repo";

test("parseFileLink: absolute, relative and file: paths with their lines", () => {
  assert.deepEqual(parseFileLink("/home/m/repo/src/a.ts", REPO), {
    path: "/home/m/repo/src/a.ts",
    directory: false,
  });
  assert.deepEqual(parseFileLink("src/a.ts:12", REPO), {
    path: "/home/m/repo/src/a.ts",
    directory: false,
    lineStart: 12,
  });
  assert.deepEqual(parseFileLink("./src/a.ts(3-9)", REPO), {
    path: "/home/m/repo/src/a.ts",
    directory: false,
    lineStart: 3,
    lineEnd: 9,
  });
  assert.deepEqual(parseFileLink("file:///tmp/x%20y.md#L4-L2", REPO), {
    path: "/tmp/x y.md",
    directory: false,
    lineStart: 4,
  });
  assert.deepEqual(parseFileLink("docs/", REPO), { path: "/home/m/repo/docs", directory: true });
});

test("parseFileLink: what is not a local path stays a plain link", () => {
  for (const href of [
    "https://example.com/a.ts",
    "mailto:a@b.c",
    "file://server/share/a.ts",
    "//host/a",
    "#heading",
    "~/notes.md",
    "a.ts?x=1",
    "../../../../../etc",
    "",
  ]) {
    assert.equal(parseFileLink(href, REPO), null, href);
  }
});

test("normalizePath resolves dot segments and refuses to climb above the root", () => {
  assert.equal(normalizePath("/a/./b/../c/"), "/a/c");
  assert.equal(normalizePath("/a/../.."), null);
  assert.equal(normalizePath("a/b"), null);
});

test("locateIn picks the closest workspace and the path relative to it", () => {
  const roots = [
    { id: "repo", directory: "/home/m/repo" },
    { id: "tree", directory: "/home/m/repo/.worktrees/t1/" },
    { id: "other", directory: "/home/m/repository" },
  ];
  assert.deepEqual(locateIn("/home/m/repo/.worktrees/t1/src/a.ts", roots), {
    workspaceId: "tree",
    relative: "src/a.ts",
  });
  assert.deepEqual(locateIn("/home/m/repo", roots), { workspaceId: "repo", relative: "" });
  assert.equal(locateIn("/home/m/rep", roots), null);
});
