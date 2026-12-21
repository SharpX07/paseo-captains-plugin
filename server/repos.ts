import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);

// A Capitán has no repo of its own: the repo of each piece of work comes from its PR's URL, and a
// local clone of it is any checkout the harness knows whose remote points to that repo.

// owner/repo of a GitHub URL: a PR (https://github.com/o/r/pull/1), a clone URL (with or without
// .git) or an ssh remote (git@github.com:o/r.git). Null when it is not one.
export function repoOfUrl(url: string): string | null {
  const match = /github\.com[/:]([\w.-]+)\/([\w.-]+?)(?:\.git)?(?:[/#?].*)?$/i.exec(url.trim());
  return match ? `${match[1]}/${match[2]}` : null;
}

export function sameRepo(a: string, b: string): boolean {
  return a.toLowerCase() === b.toLowerCase();
}

// The GitHub repos a checkout's remotes point to. Empty when the folder is not a git checkout.
export async function remotesOf(dir: string): Promise<string[]> {
  try {
    const { stdout } = await run("git", ["remote", "-v"], { cwd: dir, timeout: 10_000 });
    const repos = stdout
      .split("\n")
      .map((line) => line.split(/\s+/)[1] ?? "")
      .map(repoOfUrl)
      .filter((repo): repo is string => repo !== null);
    return [...new Set(repos)];
  } catch {
    return [];
  }
}

// The first of `checkouts` that is a clone of `repo`, or null.
export async function findClone(repo: string, checkouts: string[]): Promise<string | null> {
  for (const dir of new Set(checkouts)) {
    if (!existsSync(path.join(dir, ".git"))) continue;
    if ((await remotesOf(dir)).some((remote) => sameRepo(remote, repo))) return dir;
  }
  return null;
}
