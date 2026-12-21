import { execFile } from "node:child_process";
import { readdir, realpath } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";

// The files of a Capitán's folder that match what Miguel typed after `@` in its chat. Replaces the
// daemon's directory search Paseo's composer uses, which a plugin cannot reach. Read-only, and
// never outside the folder: in a git checkout (a Capitán created when it still had a repo) the list
// is what git knows of the working tree (so `.gitignore` applies and `.git` is not in it);
// elsewhere it is the folder's own entries. Paths are relative, and a symlink that leads out of the
// folder is dropped.

const run = promisify(execFile);

export const FILE_LIMIT = 50;
const LIST_TTL_MS = 10_000;
const SKIPPED = new Set([".git", "node_modules"]);

export interface FileHit {
  path: string;
  kind: "file" | "directory";
}

// A listing of a big repo takes a moment; typing asks again every few keystrokes.
const listings = new Map<string, { at: number; hits: Promise<FileHit[]> }>();

// A Capitán's own folder is not a git repo: its entries, without git's ignore rules.
async function listFolder(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { recursive: true, withFileTypes: true });
  return entries
    .filter((entry) => entry.isFile())
    .map((entry) =>
      path.relative(dir, path.join(entry.parentPath, entry.name)).split(path.sep).join("/"),
    );
}

async function gitFiles(repo: string): Promise<string[] | null> {
  const listed = await run(
    "git",
    ["ls-files", "-z", "--cached", "--others", "--exclude-standard"],
    {
      cwd: repo,
      maxBuffer: 256 * 1024 * 1024,
      timeout: 15_000,
    },
  ).catch(() => null);
  return listed ? listed.stdout.split("\0").filter((entry) => entry.length > 0) : null;
}

async function list(repo: string): Promise<FileHit[]> {
  const files = new Set((await gitFiles(repo)) ?? (await listFolder(repo)));
  const directories = new Set<string>();
  const hits: FileHit[] = [];
  for (const file of files) {
    const segments = file.split("/");
    if (segments.some((segment) => SKIPPED.has(segment))) continue;
    hits.push({ path: file, kind: "file" });
    for (let end = 1; end < segments.length; end += 1) {
      directories.add(segments.slice(0, end).join("/"));
    }
  }
  for (const directory of directories) hits.push({ path: directory, kind: "directory" });
  return hits;
}

function listing(repo: string): Promise<FileHit[]> {
  const cached = listings.get(repo);
  if (cached && Date.now() - cached.at < LIST_TTL_MS) return cached.hits;
  const hits = list(repo).catch(() => {
    throw new Error(`No se pudo listar los archivos de ${repo}`);
  });
  listings.set(repo, { at: Date.now(), hits });
  // A listing that failed is not kept: the next keystroke tries again.
  hits.catch(() => listings.delete(repo));
  return hits;
}

function isSubsequence(needle: string, haystack: string): boolean {
  let at = 0;
  for (const char of haystack) {
    if (char === needle[at]) at += 1;
    if (at === needle.length) return true;
  }
  return false;
}

// Lower is better: the name starts with it, the name has it, the path has it, its letters are in
// order in the path. Null when it does not match.
function score(hit: FileHit, query: string): number | null {
  const lower = hit.path.toLowerCase();
  const name = lower.slice(lower.lastIndexOf("/") + 1);
  if (name.startsWith(query)) return 0;
  if (name.includes(query)) return 1;
  if (lower.includes(query)) return 2;
  return isSubsequence(query, lower) ? 3 : null;
}

function depth(hit: FileHit): number {
  return hit.path.split("/").length;
}

export function rankHits(hits: readonly FileHit[], rawQuery: string): FileHit[] {
  const query = rawQuery.trim().toLowerCase();
  const scored: { hit: FileHit; rank: number }[] = [];
  for (const hit of hits) {
    const rank = query ? score(hit, query) : 0;
    if (rank !== null) scored.push({ hit, rank });
  }
  scored.sort(
    (a, b) =>
      a.rank - b.rank ||
      depth(a.hit) - depth(b.hit) ||
      a.hit.path.length - b.hit.path.length ||
      a.hit.path.localeCompare(b.hit.path),
  );
  return scored.map((entry) => entry.hit);
}

async function staysInside(root: string, hit: FileHit): Promise<boolean> {
  try {
    const real = await realpath(path.join(root, hit.path));
    return real === root || real.startsWith(root + path.sep);
  } catch {
    // A path git lists but the disk no longer has (a deleted file) leads nowhere.
    return false;
  }
}

/** The best `FILE_LIMIT` matches for `query`, as paths relative to `repo`. */
export async function searchFiles(repo: string, query: string): Promise<FileHit[]> {
  const root = await realpath(repo);
  const ranked = rankHits(await listing(repo), query);
  const found: FileHit[] = [];
  for (const hit of ranked) {
    if (found.length === FILE_LIMIT) break;
    if (await staysInside(root, hit)) found.push(hit);
  }
  return found;
}
