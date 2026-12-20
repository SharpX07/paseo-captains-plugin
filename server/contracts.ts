import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";

// The parts of a contract the Capitán writes. The harness adds ticket, version, captain and the
// amendment log.
export const contractBodySchema = z.object({
  scope: z.object({ allow: z.array(z.string()), deny: z.array(z.string()) }),
  interfaces: z.array(z.string()),
  acceptance: z.array(z.string()),
  tests: z.array(z.string()),
});
export type ContractBody = z.infer<typeof contractBodySchema>;

export interface Amendment {
  from: number;
  to: number;
  ask: string;
  reason: string;
}

export interface Contract extends ContractBody {
  ticket: string;
  version: number;
  captain: string;
  amendments: Amendment[];
}

export function contractPath(bitacora: string, ticket: string, version: number) {
  return path.join(bitacora, "contracts", ticket, `contract.v${version}.json`);
}

export async function latestContract(bitacora: string, ticket: string): Promise<Contract | null> {
  let version = 0;
  while (existsSync(contractPath(bitacora, ticket, version + 1))) version += 1;
  if (version === 0) return null;
  return JSON.parse(await readFile(contractPath(bitacora, ticket, version), "utf8")) as Contract;
}

function listDiff(label: string, before: string[], after: string[]): string[] {
  const added = after.filter((item) => !before.includes(item));
  const removed = before.filter((item) => !after.includes(item));
  return [
    ...added.map((item) => `+ ${label}: ${item}`),
    ...removed.map((item) => `- ${label}: ${item}`),
  ];
}

// One line per added (+) or removed (-) entry, so Miguel reads exactly what changes.
export function diffContracts(before: ContractBody, after: ContractBody): string[] {
  return [
    ...listDiff("scope.allow", before.scope.allow, after.scope.allow),
    ...listDiff("scope.deny", before.scope.deny, after.scope.deny),
    ...listDiff("interfaces", before.interfaces, after.interfaces),
    ...listDiff("acceptance", before.acceptance, after.acceptance),
    ...listDiff("tests", before.tests, after.tests),
  ];
}
