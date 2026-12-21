import { execFile } from "node:child_process";
import { tmpdir } from "node:os";
import { promisify } from "node:util";

const run = promisify(execFile);

// Outside any checkout, so gh only talks to GitHub. Branch protection still applies.
async function gh(args: string[]): Promise<string> {
  try {
    const { stdout } = await run("gh", args, { cwd: tmpdir(), maxBuffer: 32 * 1024 * 1024 });
    return stdout;
  } catch (error) {
    const detail = (error as { stderr?: string }).stderr?.trim() || String(error);
    throw new Error(`gh ${args.slice(0, 2).join(" ")}: ${detail}`, { cause: error });
  }
}

export type ChecksState = "verde" | "pendiente" | "rojo";

export interface PrFile {
  path: string;
  additions: number;
  deletions: number;
}

export interface PrFacts {
  url: string;
  number: number;
  title: string;
  state: string;
  head: string;
  base: string;
  headSha: string;
  // GitHub's mergeStateStatus: CLEAN, BEHIND, BLOCKED, DIRTY, UNSTABLE, HAS_HOOKS or UNKNOWN.
  mergeState: string;
  files: PrFile[];
  checks: ChecksState;
  failedChecks: string[];
}

interface CheckRollupItem {
  __typename: string;
  name?: string;
  context?: string;
  status?: string;
  conclusion?: string;
  state?: string;
}

const PASSING = new Set(["SUCCESS", "NEUTRAL", "SKIPPED"]);

function checksOf(rollup: CheckRollupItem[]): { checks: ChecksState; failed: string[] } {
  // A PR whose checks have not registered yet reads as pending; the CI timeout ends the wait.
  if (rollup.length === 0) return { checks: "pendiente", failed: [] };
  const failed: string[] = [];
  let pending = false;
  for (const item of rollup) {
    const name = item.name ?? item.context ?? "check";
    if (item.__typename === "CheckRun") {
      if (item.status !== "COMPLETED") pending = true;
      else if (!PASSING.has(item.conclusion ?? "")) failed.push(name);
    } else if (item.state === "PENDING" || item.state === "EXPECTED") {
      pending = true;
    } else if (item.state !== "SUCCESS") {
      failed.push(name);
    }
  }
  if (failed.length > 0) return { checks: "rojo", failed };
  return { checks: pending ? "pendiente" : "verde", failed };
}

export async function prFacts(url: string): Promise<PrFacts> {
  const raw = JSON.parse(
    await gh([
      "pr",
      "view",
      url,
      "--json",
      "number,title,state,headRefName,baseRefName,headRefOid,mergeStateStatus,files,statusCheckRollup",
    ]),
  ) as {
    number: number;
    title: string;
    state: string;
    headRefName: string;
    baseRefName: string;
    headRefOid: string;
    mergeStateStatus: string;
    files: PrFile[] | null;
    statusCheckRollup: CheckRollupItem[] | null;
  };
  const { checks, failed } = checksOf(raw.statusCheckRollup ?? []);
  return {
    url,
    number: raw.number,
    title: raw.title,
    state: raw.state,
    head: raw.headRefName,
    base: raw.baseRefName,
    headSha: raw.headRefOid,
    mergeState: raw.mergeStateStatus,
    files: (raw.files ?? []).map(({ path, additions, deletions }) => ({
      path,
      additions,
      deletions,
    })),
    checks,
    failedChecks: failed,
  };
}

export function prDiff(url: string): Promise<string> {
  return gh(["pr", "diff", url]);
}

// Without deleting the head branch: deleting it through the API closes any PR stacked on it.
export async function mergePr(url: string): Promise<void> {
  await gh(["pr", "merge", url, "--squash"]);
}

export async function retargetPr(url: string, base: string): Promise<void> {
  await gh(["pr", "edit", url, "--base", base]);
}

function repoOf(prUrl: string): string {
  const match = /github\.com\/([^/]+)\/([^/]+)\/pull\//.exec(prUrl);
  if (!match) throw new Error(`No reconozco el PR ${prUrl}`);
  return `${match[1]}/${match[2]}`;
}

export async function deleteBranch(prUrl: string, branch: string): Promise<void> {
  await gh(["api", "-X", "DELETE", `repos/${repoOf(prUrl)}/git/refs/heads/${branch}`]);
}

// Every open PR in the repo based on this branch, whichever ticket it belongs to.
export async function openPrsOnBase(prUrl: string, branch: string): Promise<string[]> {
  const out = await gh([
    "pr",
    "list",
    "--repo",
    repoOf(prUrl),
    "--base",
    branch,
    "--state",
    "open",
    "--json",
    "url",
  ]);
  return (JSON.parse(out) as { url: string }[]).map((pr) => pr.url);
}

// Brings a PR that is behind its base up to date with a merge commit, as the Update branch
// button does. Its checks then run again.
export async function updateBranch(url: string): Promise<void> {
  await gh(["pr", "update-branch", url]);
}

export async function commentPr(url: string, body: string): Promise<void> {
  await gh(["pr", "comment", url, "--body", body]);
}
