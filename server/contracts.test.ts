// Run with: node --test server/contracts.test.ts (from the repository root, after npm ci).
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, test } from "node:test";
// @ts-expect-error TS5097: node runs this file directly and needs the extension.
import { commitFiles, ensureBitacora } from "./bitacora.ts";
import {
  amendmentNotice,
  changelogPath,
  type ContractBody,
  contractPath,
  freezeNextContract,
  latestContract,
  // @ts-expect-error TS5097: node runs this file directly and needs the extension.
} from "./contracts.ts";

const V1: ContractBody = {
  scope: { allow: ["src/**"], deny: ["package.json"] },
  interfaces: ["pay(order): Receipt"],
  acceptance: ["Cobra el pedido"],
  tests: ["src/pay.test.ts"],
};
const V2: ContractBody = {
  scope: { allow: ["src/**", "migrations/**"], deny: ["package.json"] },
  interfaces: ["pay(order, currency): Receipt"],
  acceptance: ["Cobra el pedido"],
  tests: ["src/pay.test.ts", "migrations/001.test.ts"],
};

let dir = "";
const commit = (files: { relative: string; content: string }[], message: string) =>
  commitFiles(dir, files, message);
const freeze = (body: ContractBody, reason: string | null, date = "2026-12-21") =>
  freezeNextContract(dir, { ticket: "T-1", captain: "capitan-pagos", body, reason, date }, commit);
const changelog = () => readFileSync(path.join(dir, changelogPath("T-1")), "utf8");
const lastCommit = () =>
  execFileSync("git", ["log", "-1", "--format=%s", "--name-only"], { cwd: dir, encoding: "utf8" });

beforeEach(async () => {
  dir = mkdtempSync(path.join(tmpdir(), "captains-contracts-"));
  await ensureBitacora(dir);
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

test("contract_freeze writes v1 and opens CHANGELOG.md in one Bitácora commit", async () => {
  const result = await freeze(V1, null);
  assert.equal(result.version, 1);
  assert.deepEqual(result.contract.amendments, []);
  assert.match(changelog(), /## v1 · 2026-12-21/);
  assert.match(changelog(), /Motivo: contrato inicial/);
  assert.match(changelog(), /\+ allow: src\/\*\*/);
  const log = lastCommit();
  assert.match(log, /capitan-pagos: congela contracts\/T-1\/contract\.v1\.json/);
  assert.match(log, /contracts\/T-1\/CHANGELOG\.md/);
});

test("contract_amend freezes v2 at once, logs it and the Inspector reads v2", async () => {
  await freeze(V1, null);
  const result = await freeze(V2, "Hace falta la moneda", "2026-12-22");
  assert.equal(result.version, 2);
  assert.equal(result.relative, "contracts/T-1/contract.v2.json");
  assert.deepEqual(result.contract.amendments, [
    { from: 1, to: 2, reason: "Hace falta la moneda", at: "2026-12-22" },
  ]);

  const text = changelog();
  assert.ok(text.indexOf("## v1") < text.indexOf("## v2 · 2026-12-22"));
  assert.match(text, /Motivo: Hace falta la moneda/);
  assert.match(text, /\+ allow: migrations\/\*\*/);
  assert.match(text, /\+ interfaz: pay\(order, currency\): Receipt/);
  assert.match(text, /- interfaz: pay\(order\): Receipt/);
  assert.match(text, /\+ test: migrations\/001\.test\.ts/);
  // The criteria did not change.
  assert.match(text.slice(text.indexOf("## v2")), /### Criterios de aceptación\n\nSin cambios\./);

  const log = lastCommit();
  assert.match(log, /enmienda contracts\/T-1\/contract\.v2\.json \(Hace falta la moneda\)/);
  assert.match(log, /contract\.v2\.json/);
  assert.match(log, /CHANGELOG\.md/);

  // The Inspector loads the contract with latestContract: it must see the amended version.
  const current = await latestContract(dir, "T-1");
  assert.equal(current?.version, 2);
  assert.deepEqual(current?.scope.allow, V2.scope.allow);
  assert.deepEqual(current?.interfaces, V2.interfaces);
});

test("versions stay consecutive and v1 is never refrozen", async () => {
  await assert.rejects(freeze(V2, "sin v1"), /no tiene contrato: congela la v1/);
  await freeze(V1, null);
  await assert.rejects(freeze(V2, null), /ya está congelado.*contract_amend/);
  await assert.rejects(freeze(V1, "igual"), /igual al contrato v1/);
  await freeze(V2, "uno");
  const v3 = await freeze(V1, "vuelta atrás");
  assert.equal(v3.version, 3);
  assert.deepEqual(
    v3.contract.amendments.map((item: { from: number; to: number }) => [item.from, item.to]),
    [
      [1, 2],
      [2, 3],
    ],
  );
  assert.equal((await latestContract(dir, "T-1"))?.version, 3);
});

test("a ticket frozen before CHANGELOG.md existed gets its older versions backfilled", async () => {
  const legacy = (version: number, body: ContractBody, amendments: unknown[]) => {
    const file = contractPath(dir, "T-1", version);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(
      file,
      JSON.stringify({ ticket: "T-1", version, captain: "capitan-pagos", ...body, amendments }),
    );
  };
  legacy(1, V1, []);
  // An amendment Miguel approved in the Buzón before contract_amend existed.
  legacy(2, V2, [{ from: 1, to: 2, ask: "ask-7", reason: "aprobada antes" }]);
  const result = await freeze(V1, "otra vez v1");
  assert.equal(result.version, 3);
  const text = changelog();
  assert.match(text, /## v1 · sin fecha/);
  assert.match(text, /## v2 · sin fecha\n\nCapitán: capitan-pagos\. Motivo: aprobada antes/);
  assert.match(text, /## v3 · 2026-12-21/);
});

test("the Marineros' notice carries the version, the reason and a short diff", () => {
  const diff = Array.from({ length: 15 }, (_, index) => `+ tests: t${index}`);
  const text = amendmentNotice("T-1", 2, "Hace falta la moneda", diff);
  assert.match(
    text,
    /^\[Contrato\] .*v2 de T-1.*contract\.v2\.json\. Motivo: Hace falta la moneda/,
  );
  assert.match(text, /\+ tests: t11/);
  assert.doesNotMatch(text, /t12/);
  assert.match(text, /… y 3 cambios más en contracts\/T-1\/CHANGELOG\.md/);
  assert.match(text, /change_request/);
});
