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

// A scope glob is `owner/repo:glob`, which holds only for that repo, or a bare glob, which holds
// for any repo. A Capitán has no repo of its own, so one ticket can touch several.
const REPO_GLOB = /^([\w.-]+\/[\w.-]+):(.+)$/;

function globMatches(file: string, glob: string) {
  return path.matchesGlob(file, glob) || path.matchesGlob(`./${file}`, glob);
}

// Whether a file of `repo` (owner/repo, or null when unknown) matches any of `globs`.
export function matchesScope(file: string, repo: string | null, globs: string[]): boolean {
  return globs.some((glob) => {
    const prefixed = REPO_GLOB.exec(glob);
    if (!prefixed) return globMatches(file, glob);
    return (
      repo !== null &&
      prefixed[1].toLowerCase() === repo.toLowerCase() &&
      globMatches(file, prefixed[2])
    );
  });
}

// Why a file of `repo` breaks the contract's scope, or null when it is in scope. An empty allow
// list allows everything not denied.
export function scopeBreach(
  file: string,
  repo: string | null,
  scope: ContractBody["scope"],
): "deny" | "allow" | null {
  if (matchesScope(file, repo, scope.deny)) return "deny";
  if (scope.allow.length > 0 && !matchesScope(file, repo, scope.allow)) return "allow";
  return null;
}

export interface Amendment {
  from: number;
  to: number;
  reason: string;
  // The day the Capitán froze it (YYYY-MM-DD).
  at?: string;
  // Amendments Miguel approved in the Buzón, before the Capitán could amend on its own, carry the
  // ask's id. Frozen files never change, so old contracts keep it.
  ask?: string;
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

async function readContract(bitacora: string, ticket: string, version: number) {
  return JSON.parse(await readFile(contractPath(bitacora, ticket, version), "utf8")) as Contract;
}

export async function latestContract(bitacora: string, ticket: string): Promise<Contract | null> {
  let version = 0;
  while (existsSync(contractPath(bitacora, ticket, version + 1))) version += 1;
  if (version === 0) return null;
  return readContract(bitacora, ticket, version);
}

function listDiff(label: string, before: string[], after: string[]): string[] {
  const added = after.filter((item) => !before.includes(item));
  const removed = before.filter((item) => !after.includes(item));
  return [
    ...added.map((item) => `+ ${label}: ${item}`),
    ...removed.map((item) => `- ${label}: ${item}`),
  ];
}

// One line per added (+) or removed (-) entry.
export function diffContracts(before: ContractBody, after: ContractBody): string[] {
  return [
    ...listDiff("scope.allow", before.scope.allow, after.scope.allow),
    ...listDiff("scope.deny", before.scope.deny, after.scope.deny),
    ...listDiff("interfaces", before.interfaces, after.interfaces),
    ...listDiff("acceptance", before.acceptance, after.acceptance),
    ...listDiff("tests", before.tests, after.tests),
  ];
}

const EMPTY_BODY: ContractBody = {
  scope: { allow: [], deny: [] },
  interfaces: [],
  acceptance: [],
  tests: [],
};

export function changelogPath(ticket: string) {
  return `contracts/${ticket}/CHANGELOG.md`;
}

function changelogHeader(ticket: string) {
  return `# Contrato de ${ticket}\n\nUna entrada por versión congelada, en orden. Cada versión vive en \`contract.vN.json\`.\n`;
}

// One version's entry: date, version, reason and what changed in scope, interfaces, acceptance
// criteria and tests. v1 lists its whole body as added.
export function changelogEntry(input: {
  version: number;
  date: string;
  captain: string;
  reason: string;
  before: ContractBody | null;
  after: ContractBody;
}): string {
  const before = input.before ?? EMPTY_BODY;
  const sections: [string, string[]][] = [
    [
      "Alcance",
      [
        ...listDiff("allow", before.scope.allow, input.after.scope.allow),
        ...listDiff("deny", before.scope.deny, input.after.scope.deny),
      ],
    ],
    ["Interfaces", listDiff("interfaz", before.interfaces, input.after.interfaces)],
    ["Criterios de aceptación", listDiff("criterio", before.acceptance, input.after.acceptance)],
    ["Tests", listDiff("test", before.tests, input.after.tests)],
  ];
  const body = sections
    .map(([title, lines]) =>
      lines.length === 0
        ? `### ${title}\n\nSin cambios.`
        : `### ${title}\n\n\`\`\`diff\n${lines.join("\n")}\n\`\`\``,
    )
    .join("\n\n");
  return `## v${input.version} · ${input.date}\n\nCapitán: ${input.captain}. Motivo: ${input.reason}\n\n${body}\n`;
}

const INITIAL_REASON = "contrato inicial";

// Entries for the versions frozen before CHANGELOG.md existed, rebuilt from their files.
async function backfillChangelog(bitacora: string, ticket: string, upTo: number) {
  const entries: string[] = [];
  let before: Contract | null = null;
  for (let version = 1; version <= upTo; version += 1) {
    const contract = await readContract(bitacora, ticket, version);
    const amendment = contract.amendments.find((item) => item.to === version);
    entries.push(
      changelogEntry({
        version,
        date: amendment?.at ?? "sin fecha",
        captain: contract.captain,
        reason: amendment?.reason ?? INITIAL_REASON,
        before,
        after: contract,
      }),
    );
    before = contract;
  }
  return entries;
}

export type CommitFn = (
  files: { relative: string; content: string }[],
  message: string,
) => Promise<string | null>;

export class ContractError extends Error {}

// Freezes the next version of a ticket's contract with its CHANGELOG.md entry, in one Bitácora
// commit. Without a reason it freezes v1; with one it amends the latest version. Versions are
// consecutive: nothing is ever overwritten.
export async function freezeNextContract(
  bitacora: string,
  input: {
    ticket: string;
    captain: string;
    body: ContractBody;
    reason: string | null;
    date: string;
  },
  commit: CommitFn,
) {
  const previous = await latestContract(bitacora, input.ticket);
  if (input.reason === null && previous) {
    throw new ContractError(
      `El contrato v${previous.version} de ${input.ticket} ya está congelado. Para cambiarlo usa contract_amend.`,
    );
  }
  if (input.reason !== null && !previous) {
    throw new ContractError(`${input.ticket} no tiene contrato: congela la v1 con contract_freeze`);
  }
  const diff = previous ? diffContracts(previous, input.body) : [];
  if (previous && diff.length === 0) {
    throw new ContractError(`La enmienda es igual al contrato v${previous.version}`);
  }
  const version = (previous?.version ?? 0) + 1;
  if (existsSync(contractPath(bitacora, input.ticket, version))) {
    throw new ContractError(
      `Otra escritura congeló la v${version} de ${input.ticket}: vuelve a leerla`,
    );
  }
  const reason = input.reason ?? INITIAL_REASON;
  const contract: Contract = {
    ticket: input.ticket,
    version,
    captain: input.captain,
    ...input.body,
    amendments: [
      ...(previous?.amendments ?? []),
      ...(previous ? [{ from: previous.version, to: version, reason, at: input.date }] : []),
    ],
  };
  const changelogFile = path.join(bitacora, changelogPath(input.ticket));
  const existing = existsSync(changelogFile)
    ? await readFile(changelogFile, "utf8")
    : [
        changelogHeader(input.ticket),
        ...(await backfillChangelog(bitacora, input.ticket, version - 1)),
      ].join("\n");
  const entry = changelogEntry({
    version,
    date: input.date,
    captain: input.captain,
    reason,
    before: previous,
    after: input.body,
  });
  const relative = `contracts/${input.ticket}/contract.v${version}.json`;
  const head = await commit(
    [
      { relative, content: `${JSON.stringify(contract, null, 2)}\n` },
      { relative: changelogPath(input.ticket), content: `${existing.trimEnd()}\n\n${entry}` },
    ],
    previous
      ? `${input.captain}: enmienda ${relative} (${input.reason})`
      : `${input.captain}: congela ${relative}`,
  );
  return { contract, relative, version, head, diff };
}

const NOTICE_DIFF_LINES = 12;

// What a Marinero reads when its ticket's contract changes under it.
export function amendmentNotice(ticketId: string, version: number, reason: string, diff: string[]) {
  const shown = diff.slice(0, NOTICE_DIFF_LINES);
  const more = diff.length - shown.length;
  return [
    `[Contrato] Tu Capitán congeló el contrato v${version} de ${ticketId}: contracts/${ticketId}/contract.v${version}.json. Motivo: ${reason}`,
    ...shown,
    ...(more > 0 ? [`… y ${more} cambios más en contracts/${ticketId}/CHANGELOG.md`] : []),
    `Sigue sobre v${version}. Si tu tarea ya no cabe, termina con change_request.`,
  ].join("\n");
}
