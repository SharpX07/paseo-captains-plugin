// Run with: node --experimental-transform-types --import ./tests/resolve-ts.mjs --test server/inspector.test.ts
// (from the repository root). The hook resolves the extensionless imports inspector.ts shares with the bundler.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, test } from "node:test";
import type { Contract } from "./contracts.ts";
import type { PrFacts } from "./github.ts";
// @ts-expect-error TS5097: node runs this file directly and needs the extension.
import { agentsSection, precheck } from "./inspector.ts";
// @ts-expect-error TS5097: node runs this file directly and needs the extension.
import { repoOfUrl } from "./repos.ts";

function pr(url: string, files: string[], extra: Partial<PrFacts> = {}): PrFacts {
  return {
    url,
    number: Number(url.split("/").pop()),
    title: "PR",
    state: "OPEN",
    head: `rama-${url}`,
    base: "main",
    headSha: "abcdef1234567",
    mergeState: "CLEAN",
    files: files.map((file) => ({ path: file, additions: 1, deletions: 0 })),
    checks: "verde",
    failedChecks: [],
    ...extra,
  };
}

function contract(allow: string[], deny: string[] = []): Contract {
  return {
    ticket: "T-1",
    version: 1,
    captain: "capitan-pagos",
    amendments: [],
    scope: { allow, deny },
    interfaces: [],
    acceptance: [],
    tests: [],
  } as unknown as Contract;
}

// Each PR stands alone (base main) so only the scope rules speak.
function check(prs: PrFacts[], scope: Contract) {
  const verdict = precheck(
    { prs, contract: scope, files: prs.flatMap((item) => item.files.map((file) => file.path)) },
    500,
    false,
  );
  return verdict.kind === "rechazar" ? verdict.findings : [];
}

const A = "https://github.com/SharpX07/a/pull/1";
const B = "https://github.com/SharpX07/b/pull/2";

test("repoOfUrl reads owner/repo from PR, clone and ssh URLs", () => {
  assert.equal(repoOfUrl(A), "SharpX07/a");
  assert.equal(
    repoOfUrl("https://github.com/SharpX07/paseo-captains-plugin.git"),
    "SharpX07/paseo-captains-plugin",
  );
  assert.equal(repoOfUrl("git@github.com:SharpX07/b.git"), "SharpX07/b");
  assert.equal(repoOfUrl("https://github.com/o/r.github.io"), "o/r.github.io");
  assert.equal(repoOfUrl("/srv/no-es-url"), null);
});

test("a repo-prefixed allow glob holds only in its repo", () => {
  const scope = contract(["SharpX07/a:server/**"]);
  assert.deepEqual(check([pr(A, ["server/x.ts"])], scope), []);
  const findings = check([pr(B, ["server/x.ts"])], scope);
  assert.equal(findings.length, 1);
  assert.equal(findings[0].archivo, "server/x.ts");
  assert.match(findings[0].detalle, /fuera de scope\.allow del contrato v1 \(repo SharpX07\/b\)/);
});

test("a bare glob holds in any repo", () => {
  const scope = contract(["server/**"]);
  assert.deepEqual(check([pr(A, ["server/x.ts"]), pr(B, ["server/x.ts"])], scope), []);
});

test("the same file in PRs of two repos is checked once per repo", () => {
  const again = pr("https://github.com/SharpX07/b/pull/3", ["server/x.ts"], { base: `rama-${B}` });
  const prs = [pr(A, ["server/x.ts"]), pr(B, ["server/x.ts"]), again];
  assert.equal(check(prs, contract(["SharpX07/a:server/**"])).length, 1);
});

test("the repo prefix ignores case and a prefixed deny holds only in its repo", () => {
  const scope = contract(["server/**"], ["sharpx07/B:server/secret/**"]);
  assert.deepEqual(check([pr(A, ["server/secret/k.ts"])], scope), []);
  const findings = check([pr(B, ["server/secret/k.ts"])], scope);
  assert.equal(findings.length, 1);
  assert.match(findings[0].detalle, /scope\.deny/);
});

let dir = "";
beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "captains-inspector-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

function clone(name: string, remote: string, agents: string | null) {
  const repo = path.join(dir, name);
  mkdirSync(repo);
  execFileSync("git", ["init", "-q"], { cwd: repo });
  execFileSync("git", ["remote", "add", "origin", remote], { cwd: repo });
  if (agents !== null) writeFileSync(path.join(repo, "AGENTS.md"), agents);
  return repo;
}

test("the Inspector reads the AGENTS.md of each repo the PRs touch", async () => {
  const a = clone("a", "https://github.com/SharpX07/a.git", "Reglas de A");
  const b = clone("b", "git@github.com:SharpX07/b.git", "Reglas de B");
  const notGit = path.join(dir, "capitanes", "capitan-pagos");
  mkdirSync(notGit, { recursive: true });

  const section = await agentsSection([{ url: A }, { url: B }], [notGit, b, a]);
  assert.match(section.text, new RegExp(`## SharpX07/a \\(clon local en ${a}\\)\\nReglas de A`));
  assert.match(section.text, new RegExp(`## SharpX07/b \\(clon local en ${b}\\)\\nReglas de B`));
  assert.deepEqual(section.clones, [a, b]);
});

test("a stack is checked within each repo, not across repos", () => {
  const scope = contract([]);
  const stacked = pr("https://github.com/SharpX07/a/pull/3", ["x.ts"], { base: `rama-${A}` });
  assert.deepEqual(check([pr(A, ["x.ts"]), pr(B, ["x.ts"]), stacked], scope), []);
  const loose = pr("https://github.com/SharpX07/a/pull/3", ["x.ts"]);
  const findings = check([pr(A, ["x.ts"]), pr(B, ["x.ts"]), loose], scope);
  assert.equal(findings.length, 1);
  assert.match(findings[0].detalle, /la base del PR #3 es main/);
});

test("a repo without a local clone is reviewed from its diff and does not fail", async () => {
  const a = clone("a", "https://github.com/SharpX07/a.git", null);
  const section = await agentsSection([{ url: A }, { url: B }], [a]);
  assert.match(
    section.text,
    /## SharpX07\/a \(clon local en .*\)\n\(el repo no tiene AGENTS\.md\)/,
  );
  assert.match(
    section.text,
    /## SharpX07\/b\n\(no hay un clon local: revisa este repo solo con su diff\)/,
  );
  assert.deepEqual(section.clones, [a]);
});
