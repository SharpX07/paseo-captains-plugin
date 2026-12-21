// Adaptado de paseo-bots (MIT): shared/file-link.ts
import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";

// A path in a Capitán's reply, read from a link's href: `/abs/file.ts`, `src/a.ts:12`,
// `file:///abs/a.ts#L3-L9` or `dir/`. Relative paths are relative to the Capitán's repo. POSIX
// only: the daemon's paths are what its agents write.

export interface FileLink {
  /** Absolute, without `.` or `..` segments and without a trailing slash. */
  path: string;
  directory: boolean;
  lineStart?: number;
  lineEnd?: number;
}

export interface WorkspaceRoot {
  id: string;
  directory: string;
}

const LINE_FRAGMENT = /#L(\d{1,9})(?:C\d{1,9})?(?:-L?(\d{1,9})(?:C\d{1,9})?)?$/i;
const COLON_LINES = /^(.+?):([1-9]\d{0,8})(?::\d{1,9})?(?:-([1-9]\d{0,8})(?::\d{1,9})?)?$/;
const PAREN_LINES = /^(.+?)\(([1-9]\d{0,8})(?:,\d{1,9})?(?:-([1-9]\d{0,8})(?:,\d{1,9})?)?\)$/;
const URI_SCHEME = /^[A-Za-z][A-Za-z0-9+.-]*:/;

type Lines = Pick<FileLink, "lineStart" | "lineEnd">;

function hasControlChars(value: string) {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code < 0x20 || code === 0x7f) return true;
  }
  return false;
}

function toLines(startRaw: string, endRaw: string | undefined): Lines {
  const start = Number(startRaw);
  const end = endRaw === undefined ? 0 : Number(endRaw);
  if (start < 1) return {};
  return end >= start ? { lineStart: start, lineEnd: end } : { lineStart: start };
}

function decodeOnce(value: string) {
  return value.replace(/(?:%[0-9A-Fa-f]{2})+/g, (run) => {
    try {
      return decodeURIComponent(run);
    } catch {
      return run;
    }
  });
}

/** `/a/./b/../c` → `/a/c`; null for a relative path, `//host` or one that climbs above `/`. */
export function normalizePath(raw: string): string | null {
  if (!raw.startsWith("/") || raw.startsWith("//") || hasControlChars(raw)) return null;
  const stack: string[] = [];
  for (const part of raw.split("/")) {
    if (!part || part === ".") continue;
    if (part !== "..") stack.push(part);
    else if (stack.pop() === undefined) return null;
  }
  return `/${stack.join("/")}`;
}

/** The path of a local `file:` URL, or null for a remote one. */
function fileUrlPath(raw: string): string | null {
  try {
    const url = new URL(raw.replace(/#/g, "%23").replace(/\?/g, "%3F"));
    if (url.username || url.password || url.port) return null;
    if (url.hostname && url.hostname.toLowerCase() !== "localhost") return null;
    return decodeOnce(url.pathname);
  } catch {
    return null;
  }
}

/** A path that is not a `file:` URL, with the lines a `:12` or `(3-9)` suffix names. */
function plainPath(raw: string, hasFragment: boolean): { path: string; lines?: Lines } | null {
  if (/^(?:#|\/\/)/.test(raw) || raw.includes("://") || raw.includes("?")) return null;
  const base = raw.split("#")[0] ?? "";
  const suffix = hasFragment ? null : (COLON_LINES.exec(base) ?? PAREN_LINES.exec(base));
  const path = suffix ? suffix[1] : base;
  if (URI_SCHEME.test(path)) return null;
  return { path: decodeOnce(path), ...(suffix ? { lines: toLines(suffix[2], suffix[3]) } : {}) };
}

/** The path and lines a link's href points at, or null when it is not a local file path. */
export function parseFileLink(href: string, repo: string): FileLink | null {
  let raw = href.trim();
  if (!raw || hasControlChars(raw)) return null;
  let lines: Lines = {};
  const fragment = LINE_FRAGMENT.exec(raw);
  if (fragment) {
    raw = raw.slice(0, fragment.index);
    lines = toLines(fragment[1], fragment[2]);
  }
  const local = /^file:/i.test(raw) ? fileUrlPath(raw) : null;
  const base = local === null ? plainPath(raw, fragment !== null) : { path: local };
  if (!base || (local === null && /^file:/i.test(raw))) return null;
  raw = base.path.normalize("NFC");
  if (base.lines) lines = base.lines;
  if (!raw || raw === "~" || raw.startsWith("~/")) return null;
  const directory = raw.endsWith("/");
  const path = normalizePath(raw.startsWith("/") ? raw : `${repo}/${raw}`);
  if (!path || path === "/") return null;
  if (directory) return { path, directory };
  return { path, directory, ...lines };
}

/** True when `path` is `root` or inside it. */
export function isInside(path: string, root: string) {
  return path === root || path.startsWith(root === "/" ? "/" : `${root}/`);
}

/** The workspace whose directory holds `path` most closely, and the path relative to it. */
export function locateIn(
  path: string,
  roots: readonly WorkspaceRoot[],
): { workspaceId: string; relative: string } | null {
  let best: { id: string; directory: string } | null = null;
  for (const root of roots) {
    const directory = normalizePath(root.directory);
    if (!directory || !isInside(path, directory)) continue;
    if (!best || directory.length > best.directory.length) best = { id: root.id, directory };
  }
  if (!best) return null;
  return { workspaceId: best.id, relative: path.slice(best.directory.length).replace(/^\//, "") };
}

// Where a pressed path opens: a file panel, or the explorer at a folder, in a workspace of this
// daemon. A path of the Bodega opens a workspace there the first time.
export const locateFileRpc = defineRpc({
  name: "captains.file.locate",
  input: z.object({ captainId: z.string().min(1).max(80), href: z.string().min(1).max(4096) }),
  output: z.object({
    workspaceId: z.string(),
    path: z.string(),
    directory: z.boolean(),
    lineStart: z.number().int().positive().optional(),
    lineEnd: z.number().int().positive().optional(),
  }),
});
