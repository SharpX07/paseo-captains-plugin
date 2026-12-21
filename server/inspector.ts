import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import type { Contract } from "./contracts";
import { latestContract, scopeBreach } from "./contracts";
import type { Crew, PaseoApi } from "./crew";
import { commentPr, type PrFacts, prDiff, prFacts } from "./github";
import { extractJson } from "./json";
import { providerFor } from "./profiles";
import { findClone, repoOfUrl } from "./repos";
import type { Captain, Inspection, Marinero, State, Ticket } from "./state";

const INSPECTOR_TIMEOUT_MS = 10 * 60_000;
const MAX_ATTEMPTS = 3;
// An en_curso round this old lost its agent, usually to a plugin restart.
const STALE_RUN_MS = 15 * 60_000;
const DIFF_CHARS = 150_000;
const EVIDENCE_CHARS = 3_000;
const AGENTS_CHARS = 8_000;

// Generated files do not count against the PR size limit.
const GENERATED = [
  "**/package-lock.json",
  "**/pnpm-lock.yaml",
  "**/yarn.lock",
  "**/*.lock",
  "**/go.sum",
  "**/*.snap",
  "**/__snapshots__/**",
];

// Files Miguel reads line by line whatever the Inspector says. Dependency manifests also make the
// merge ask urgent.
const MANIFESTS = [
  "**/package.json",
  "**/pyproject.toml",
  "**/requirements*.txt",
  "**/go.mod",
  "**/Cargo.toml",
  "**/Gemfile",
  "**/pom.xml",
  "**/build.gradle*",
];
const SENSITIVE = [
  "**/migrations/**",
  "**/migration/**",
  "**/*.sql",
  "**/auth/**",
  "**/*auth*.*",
  "**/*permission*.*",
  "**/.github/workflows/**",
  "**/AGENTS.md",
  "**/CODEOWNERS",
];

// What a diff changes, without where: a rebase moves hunk positions and blob ids, not the lines a
// PR adds or removes or the context around them.
export function diffFingerprint(diffs: string[]): string {
  const normalized = diffs.map((diff) =>
    diff
      .split("\n")
      .filter((line) => !line.startsWith("index "))
      .map((line) => line.replace(/^@@ -\d+(?:,\d+)? \+\d+(?:,\d+)? @@/, "@@"))
      .join("\n"),
  );
  return createHash("sha256").update(normalized.join("\0")).digest("hex");
}

// Whether a round's approval holds for the PRs' current diffs. A rebase that leaves every diff as
// the Inspector read it keeps it; any other change needs a new round. Rounds approved before diffs
// were fingerprinted have no hash and never survive.
export function diffKeepsApproval(latest: Inspection | null, diffs: string[]): boolean {
  if (latest?.status !== "aprobado" || !latest.diffHash) return false;
  return diffFingerprint(diffs) === latest.diffHash;
}

function matchesAny(file: string, globs: string[]): boolean {
  return globs.some((glob) => path.matchesGlob(file, glob) || path.matchesGlob(`./${file}`, glob));
}

const findingSchema = z.object({
  severidad: z.enum(["bloqueante", "mayor", "menor"]),
  archivo: z
    .string()
    .nullish()
    .transform((value) => value ?? ""),
  detalle: z.string(),
});
export type Finding = z.infer<typeof findingSchema>;

const guideGroupSchema = z.object({
  criticidad: z.enum(["central", "soporte", "boilerplate"]),
  archivos: z.array(z.string()),
  nota: z.string().default(""),
});

const verdictSchema = z.object({
  veredicto: z.enum(["aprobado", "rechazado"]),
  resumen: z.string(),
  contrato: z
    .array(z.object({ criterio: z.string(), cumple: z.boolean(), nota: z.string().default("") }))
    .default([]),
  hallazgos: z.array(findingSchema).default([]),
  evidencia: z
    .array(
      z.object({
        afirmacion: z.string(),
        respaldada: z.boolean(),
        // Whether the claim backs a contract criterion. Only those can sink a round.
        material: z.boolean().default(true),
        fuente: z.string().default(""),
      }),
    )
    .default([]),
  guia: z
    .object({
      grupos: z.array(guideGroupSchema).default([]),
      acoplamientos: z.array(z.string()).default([]),
    })
    .default({ grupos: [], acoplamientos: [] }),
});
export type Verdict = z.infer<typeof verdictSchema> & {
  // Set by the harness, not the agent.
  auditoria: string[];
  dependencias: boolean;
  por: "reglas" | "inspector";
};

const OUTPUT_SCHEMA = {
  type: "object",
  required: ["veredicto", "resumen", "contrato", "hallazgos", "evidencia", "guia"],
  properties: {
    veredicto: { enum: ["aprobado", "rechazado"] },
    resumen: { type: "string" },
    contrato: {
      type: "array",
      items: {
        type: "object",
        required: ["criterio", "cumple"],
        properties: {
          criterio: { type: "string" },
          cumple: { type: "boolean" },
          nota: { type: "string" },
        },
      },
    },
    hallazgos: {
      type: "array",
      items: {
        type: "object",
        required: ["severidad", "detalle"],
        properties: {
          severidad: { enum: ["bloqueante", "mayor", "menor"] },
          archivo: { type: "string" },
          detalle: { type: "string" },
        },
      },
    },
    evidencia: {
      type: "array",
      items: {
        type: "object",
        required: ["afirmacion", "respaldada", "material"],
        properties: {
          afirmacion: { type: "string" },
          respaldada: { type: "boolean" },
          material: { type: "boolean" },
          fuente: { type: "string" },
        },
      },
    },
    guia: {
      type: "object",
      required: ["grupos", "acoplamientos"],
      properties: {
        grupos: {
          type: "array",
          items: {
            type: "object",
            required: ["criticidad", "archivos"],
            properties: {
              criticidad: { enum: ["central", "soporte", "boilerplate"] },
              archivos: { type: "array", items: { type: "string" } },
              nota: { type: "string" },
            },
          },
        },
        acoplamientos: { type: "array", items: { type: "string" } },
      },
    },
  },
};

const RESPONSE_TEMPLATE = JSON.stringify(
  {
    veredicto: "aprobado",
    resumen: "Una o dos frases.",
    contrato: [{ criterio: "Texto del criterio", cumple: true, nota: "Dónde se ve" }],
    hallazgos: [{ severidad: "menor", archivo: "src/x.js", detalle: "Qué pasa" }],
    evidencia: [
      { afirmacion: "npm test 10/10", respaldada: true, material: true, fuente: "ruta o PR" },
    ],
    guia: {
      grupos: [{ criticidad: "central", archivos: ["src/x.js"], nota: "Por qué" }],
      acoplamientos: ["Qué módulo pasa a depender de cuál"],
    },
  },
  null,
  2,
);

interface Gathered {
  prs: PrFacts[];
  contract: Contract | null;
  files: string[];
}

// A stack lives in one repo: each PR stands on the previous PR of its own repo.
function stackFindings(prs: PrFacts[]): Finding[] {
  const findings: Finding[] = [];
  const previous = new Map<string, PrFacts>();
  for (const pr of prs) {
    const repo = (repoOfUrl(pr.url) ?? "").toLowerCase();
    const before = previous.get(repo);
    previous.set(repo, pr);
    if (before && pr.base !== before.head) {
      findings.push({
        severidad: "bloqueante",
        archivo: "",
        detalle: `Los PRs no están apilados en el orden dado: la base del PR #${pr.number} es ${pr.base}, no ${before.head}`,
      });
    }
  }
  return findings;
}

// Each PR is checked against the scope of its own repo, taken from its URL.
function scopeFindings(prs: PrFacts[], contract: Contract): Finding[] {
  const findings: Finding[] = [];
  const seen = new Set<string>();
  for (const pr of prs) {
    const repo = repoOfUrl(pr.url);
    for (const { path: file } of pr.files) {
      const key = `${repo ?? ""}:${file}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const breach = scopeBreach(file, repo, contract.scope);
      if (!breach) continue;
      findings.push({
        severidad: "bloqueante",
        archivo: file,
        detalle: `${breach === "deny" ? "Está en scope.deny" : "Está fuera de scope.allow"} del contrato v${contract.version}${repo ? ` (repo ${repo})` : ""}`,
      });
    }
  }
  return findings;
}

// Checks that need no model: open PRs, green CI, size, the stack's order and the contract's scope.
// "esperar" means CI is still running.
export function precheck(
  gathered: Gathered,
  maxPrLines: number,
  // Whether Miguel answered a dependencia_externa ask for this ticket.
  dependencyAsked: boolean,
): { kind: "esperar" } | { kind: "rechazar"; findings: Finding[] } | { kind: "seguir" } {
  const findings: Finding[] = [];
  const { prs, contract } = gathered;
  for (const pr of prs) {
    if (pr.state !== "OPEN") {
      findings.push({
        severidad: "bloqueante",
        archivo: "",
        detalle: `El PR #${pr.number} está ${pr.state}, no abierto`,
      });
    }
    if (pr.checks === "rojo") {
      findings.push({
        severidad: "bloqueante",
        archivo: "",
        detalle: `La CI del PR #${pr.number} falla: ${pr.failedChecks.join(", ")}`,
      });
    }
    const lines = pr.files
      .filter((file) => !matchesAny(file.path, GENERATED))
      .reduce((sum, file) => sum + file.additions + file.deletions, 0);
    if (lines > maxPrLines) {
      findings.push({
        severidad: "bloqueante",
        archivo: "",
        detalle: `El PR #${pr.number} cambia ${lines} líneas (máximo ${maxPrLines}). Divídelo en PRs apilados: contratos y tipos, casos de uso y tests, adaptadores, wiring.`,
      });
    }
  }
  findings.push(...stackFindings(prs));
  const manifests = gathered.files.filter((file) => matchesAny(file, MANIFESTS));
  if (manifests.length > 0 && !dependencyAsked) {
    findings.push({
      severidad: "bloqueante",
      archivo: manifests.join(", "),
      detalle:
        "Cambia un manifiesto de dependencias sin un ask_human de tipo dependencia_externa respondido para este ticket",
    });
  }
  if (!contract) {
    findings.push({
      severidad: "bloqueante",
      archivo: "",
      detalle: "El ticket no tiene contrato congelado",
    });
  } else {
    findings.push(...scopeFindings(prs, contract));
  }
  if (findings.length > 0) return { kind: "rechazar", findings };
  if (prs.some((pr) => pr.checks === "pendiente")) return { kind: "esperar" };
  return { kind: "seguir" };
}

async function excerpt(file: string, chars: number): Promise<string> {
  try {
    const info = await stat(file);
    if (!info.isFile()) return "(carpeta)";
    const text = await readFile(file, "utf8");
    return text.length > chars ? `${text.slice(0, chars)}\n…(recortado)` : text;
  } catch (error) {
    return `(no se pudo leer: ${String(error)})`;
  }
}

async function marineroSection(marineros: Marinero[]): Promise<string> {
  if (marineros.length === 0) return "(ningún Marinero reportó en este ticket)";
  const parts: string[] = [];
  for (const marinero of marineros) {
    parts.push(
      `## Marinero ${marinero.agentId.slice(0, 8)} (${marinero.status}${marinero.branch ? `, rama ${marinero.branch}` : ""})\n${marinero.summary ?? "(sin resumen)"}`,
    );
    if (marinero.serverId) {
      // A station Marinero cannot write to the Bodega: its evidence is what it cites (commands,
      // commits, PR or CI links), and the plugin kept its last messages here.
      parts.push(
        `Trabajó en una estación (${marinero.serverId}), sin acceso a la Bodega. Su evidencia son citas, no archivos; contrástalas con el diff y con la CI de arriba. Sus últimos mensajes están en ${marinero.bodegaDir}.`,
      );
      if (marinero.evidence.length > 0) {
        parts.push(
          `### Evidencia citada\n${marinero.evidence.map((item) => `- ${item}`).join("\n")}`,
        );
      }
      continue;
    }
    for (const file of marinero.evidence) {
      parts.push(`### Evidencia ${file}\n\`\`\`\n${await excerpt(file, EVIDENCE_CHARS)}\n\`\`\``);
    }
  }
  return parts.join("\n\n");
}

// The AGENTS.md of each repo the PRs touch, from a local clone of it. A repo without a known clone
// is reviewed from its gh diff alone.
export async function agentsSection(
  prs: { url: string }[],
  checkouts: string[],
): Promise<{ text: string; clones: string[] }> {
  const repos = [...new Set(prs.map((pr) => repoOfUrl(pr.url) ?? pr.url))];
  const parts: string[] = [];
  const clones: string[] = [];
  for (const repo of repos) {
    const clone = await findClone(repo, checkouts);
    if (!clone) {
      parts.push(`## ${repo}\n(no hay un clon local: revisa este repo solo con su diff)`);
      continue;
    }
    clones.push(clone);
    const agentsFile = path.join(clone, "AGENTS.md");
    const agents = existsSync(agentsFile)
      ? await excerpt(agentsFile, AGENTS_CHARS)
      : "(el repo no tiene AGENTS.md)";
    parts.push(`## ${repo} (clon local en ${clone})\n${agents}`);
  }
  return { text: parts.join("\n\n"), clones };
}

// Checkouts the harness knows on this host: Paseo's git workspaces (project roots first, then
// worktrees) and the folders of Capitanes created when a Capitán still had a repo.
async function knownCheckouts(paseo: PaseoApi, state: State): Promise<string[]> {
  const listed = await paseo.workspaces
    .list({ includeBackground: true, page: { limit: 500 } })
    .then((result) => result.entries.filter((entry) => entry.projectKind === "git"))
    .catch(() => []);
  return [
    ...listed.map((entry) => entry.projectRootPath),
    ...listed.flatMap((entry) => entry.workspaceDirectory ?? []),
    ...state.captains().map((captain) => captain.home),
  ];
}

function inspectorPrompt(input: {
  ticket: Ticket;
  contract: Contract;
  prs: PrFacts[];
  diffs: string[];
  agents: string;
  marineros: string;
}): string {
  const { ticket, contract, prs, diffs } = input;
  const amendments =
    contract.amendments.length === 0
      ? "ninguna"
      : contract.amendments
          .map((item) => `v${item.from}→v${item.to} (${item.at ?? item.ask}): ${item.reason}`)
          .join("\n");
  const prSections = prs.map(
    (pr, index) =>
      `## PR #${pr.number} (${index + 1} de ${prs.length} en orden de merge): ${pr.title}\n${pr.head} → ${pr.base}\n\`\`\`diff\n${diffs[index]}\n\`\`\``,
  );
  return `Eres el Inspector del harness Capitanes: un revisor independiente que no participó en escribir este código. Revisa el diff final contra el contrato vigente: la última versión congelada. El Capitán decide las enmiendas; las de abajo ya rigen. No puedes editar ni ejecutar nada. Puedes leer archivos de los clones locales de los repos (abajo) y de la Bodega con Read, Grep y Glob si necesitas contexto. Responde solo con el JSON pedido, en español.

Apruebas solo si se cumplen las tres condiciones:
1. Cada criterio de aceptación, interfaz y test del contrato se cumple; lista cada uno en "contrato".
2. No hay código huérfano (sin uso ni test) ni desviaciones de diseño que el contrato vigente no recoja.
3. Cada resultado que afirman los Marineros (tests que pasan, métricas, comportamiento) tiene respaldo en su evidencia o en el diff; lista cada afirmación en "evidencia". Marca material: true si la afirmación sostiene un criterio del contrato; una afirmación material sin respaldo rechaza la entrega. Las demás (detalles del commit, comentarios) van con material: false.

Usa "bloqueante" para lo que rompe el contrato o fabrica resultados, "mayor" para bugs o desviaciones, "menor" para estilo. Con cualquier bloqueante o mayor el veredicto es rechazado.

Además arma la guía del PR para Miguel: agrupa los archivos por criticidad (central: lógica de dominio y contratos; soporte: adaptadores y tests; boilerplate: config, snapshots, generado) y señala acoplamientos entre módulos que el diff crea o refuerza.

Responde con un objeto JSON con exactamente estas claves y tipos (los valores son ejemplos):
\`\`\`json
${RESPONSE_TEMPLATE}
\`\`\`

# CI
El harness ya comprobó la CI de cada PR con GitHub: ${prs.map((pr) => `PR #${pr.number} en verde (commit ${pr.headSha.slice(0, 7)})`).join("; ")}. Tómalo como evidencia de CI.

# Ticket ${ticket.id}: ${ticket.title}
${ticket.body || "(sin descripción)"}

# Contrato vigente (v${contract.version})
\`\`\`json
${JSON.stringify({ scope: contract.scope, interfaces: contract.interfaces, acceptance: contract.acceptance, tests: contract.tests }, null, 2)}
\`\`\`
Enmiendas: ${amendments}

# AGENTS.md de cada repo
${input.agents}

# Reportes de los Marineros
${input.marineros}

# Diff
${prSections.join("\n\n")}`;
}

function verdictMarkdown(ticket: Ticket, round: number, verdict: Verdict): string {
  const lines = [
    `# Inspector · ${ticket.id} · ronda ${round}`,
    "",
    `**Veredicto:** ${verdict.veredicto} (${verdict.por === "reglas" ? "reglas del harness" : "agente Inspector"})`,
    "",
    verdict.resumen,
  ];
  if (verdict.hallazgos.length > 0) {
    lines.push("", "## Hallazgos");
    for (const finding of verdict.hallazgos) {
      lines.push(
        `- **${finding.severidad}**${finding.archivo ? ` \`${finding.archivo}\`` : ""}: ${finding.detalle}`,
      );
    }
  }
  if (verdict.contrato.length > 0) {
    lines.push("", "## Contrato");
    for (const item of verdict.contrato) {
      lines.push(
        `- [${item.cumple ? "x" : " "}] ${item.criterio}${item.nota ? ` (${item.nota})` : ""}`,
      );
    }
  }
  if (verdict.evidencia.length > 0) {
    lines.push("", "## Evidencia");
    for (const item of verdict.evidencia) {
      lines.push(
        `- ${item.respaldada ? "respaldada" : "SIN RESPALDO"}: ${item.afirmacion}${item.fuente ? ` (${item.fuente})` : ""}`,
      );
    }
  }
  lines.push("", guideMarkdown(verdict, null));
  return lines.join("\n");
}

// The PR Guide: what to read closely and what can be skimmed. With `files`, only that PR's part.
function guideMarkdown(verdict: Verdict, files: string[] | null): string {
  const keep = (list: string[]) => (files ? list.filter((file) => files.includes(file)) : list);
  const lines = ["## Guía del PR"];
  const audit = keep(verdict.auditoria);
  if (audit.length > 0) {
    lines.push(
      "",
      `**Leer línea por línea${verdict.dependencias ? " (toca dependencias)" : ""}:**`,
      ...audit.map((file) => `- \`${file}\``),
    );
  }
  for (const level of ["central", "soporte", "boilerplate"] as const) {
    for (const group of verdict.guia.grupos.filter((item) => item.criticidad === level)) {
      const groupFiles = keep(group.archivos);
      if (groupFiles.length === 0) continue;
      lines.push(
        "",
        `**${level}**${group.nota ? `: ${group.nota}` : ""}`,
        ...groupFiles.map((file) => `- \`${file}\``),
      );
    }
  }
  if (verdict.guia.acoplamientos.length > 0) {
    lines.push("", "**Acoplamientos:**", ...verdict.guia.acoplamientos.map((item) => `- ${item}`));
  }
  return lines.join("\n");
}

// The Inspector reviews a ticket's PRs before Miguel sees the merge ask. Each round is a row in
// SQLite, so a restart resumes it: the sweep advances rounds waiting for CI and retries rounds
// whose agent failed.
export class Inspector {
  private readonly running = new Set<number>();

  constructor(private readonly crew: Crew) {}

  async start(paseo: PaseoApi, ticket: Ticket): Promise<Inspection> {
    const state = await this.crew.state();
    const open = state.latestInspection(ticket.id);
    if (open && (open.status === "esperando_ci" || open.status === "en_curso")) return open;
    const inspection = state.insertInspection(ticket.id);
    state.updateTicket(ticket.id, { status: "verificando" });
    this.advance(paseo, inspection.id).catch((error: unknown) =>
      console.error(`[captains] inspection ${inspection.id} failed`, error),
    );
    return inspection;
  }

  async sweep(paseo: PaseoApi) {
    const state = await this.crew.state();
    for (const inspection of state.openInspections()) {
      if (this.running.has(inspection.id)) continue;
      if (inspection.status === "en_curso") {
        if (await this.resume(paseo, inspection)) continue;
        state.updateInspection(inspection.id, { status: "error" });
      }
      if (inspection.status === "error" && inspection.attempts >= MAX_ATTEMPTS) continue;
      await this.advance(paseo, inspection.id);
    }
  }

  // Heads of the round Miguel's merge order relies on: the latest approved round.
  async approvedHeads(ticketId: string): Promise<string[] | null> {
    const latest = (await this.crew.state()).latestInspection(ticketId);
    return latest?.status === "aprobado" ? latest.heads : null;
  }

  // The PRs moved since the approval: whether it still holds (see diffKeepsApproval). It only
  // reads; the caller moves the approval with moveApproval.
  async approvalSurvives(
    ticket: Ticket,
    readDiffs: () => Promise<string[]> = () => Promise.all(ticket.prs.map((pr) => prDiff(pr.url))),
  ): Promise<boolean> {
    const latest = (await this.crew.state()).latestInspection(ticket.id);
    // Without an approval with a hash there is nothing to keep, and no diffs to fetch.
    if (latest?.status !== "aprobado" || !latest.diffHash) return false;
    // A diff that cannot be read (gh down, a PR gone) cannot prove the approval holds: a new
    // round, as before diffs were compared.
    let diffs: string[];
    try {
      diffs = await readDiffs();
    } catch (error) {
      console.error(`[captains] ${ticket.id}: could not read the PR diffs`, error);
      return false;
    }
    return diffKeepsApproval(latest, diffs);
  }

  // Points the latest approval at the PRs' new heads, after approvalSurvives said it holds.
  async moveApproval(ticketId: string, heads: string[]) {
    const state = await this.crew.state();
    const latest = state.latestInspection(ticketId);
    if (latest?.status === "aprobado") state.updateInspection(latest.id, { heads });
  }

  private async advance(paseo: PaseoApi, id: number) {
    if (this.running.has(id)) return;
    this.running.add(id);
    try {
      await this.advanceOnce(paseo, id);
    } finally {
      this.running.delete(id);
    }
  }

  private async advanceOnce(paseo: PaseoApi, id: number) {
    const state = await this.crew.state();
    const settings = await this.crew.settings();
    const layout = await this.crew.layout();
    const inspection = state.inspection(id);
    if (!inspection) return;
    const ticket = state.ticket(inspection.ticketId);
    const captain = ticket?.captainId ? state.captain(ticket.captainId) : null;
    if (!ticket || !captain) return;

    let gathered: Gathered;
    try {
      const prs = await Promise.all(ticket.prs.map((pr) => prFacts(pr.url)));
      gathered = {
        prs,
        contract: await latestContract(layout.bitacora, ticket.id),
        files: [...new Set(prs.flatMap((pr) => pr.files.map((file) => file.path)))],
      };
    } catch (error) {
      state.updateInspection(id, { status: "error", attempts: inspection.attempts + 1 });
      console.error(`[captains] inspection ${id}: ${String(error)}`);
      return;
    }
    const heads = gathered.prs.map((pr) => pr.headSha);
    const auditoria = gathered.files.filter((file) =>
      matchesAny(file, [...MANIFESTS, ...SENSITIVE]),
    );
    const dependencias = gathered.files.some((file) => matchesAny(file, MANIFESTS));
    const harness = { auditoria, dependencias };

    const dependencyAsked = state
      .asks("respondida")
      .some((ask) => ask.ticketId === ticket.id && ask.kind === "dependencia_externa");
    const pre = precheck(gathered, settings.verification.maxPrLines, dependencyAsked);
    if (pre.kind === "esperar") {
      const waited = Date.now() - Date.parse(inspection.createdAt);
      if (waited < settings.verification.ciTimeoutMinutes * 60_000) {
        state.updateInspection(id, { status: "esperando_ci", heads });
        return;
      }
      await this.finish(paseo, inspection, ticket, captain, heads, {
        veredicto: "rechazado",
        resumen: `La CI no terminó en ${settings.verification.ciTimeoutMinutes} minutos.`,
        contrato: [],
        hallazgos: [
          { severidad: "bloqueante", archivo: "", detalle: "La CI sigue pendiente o no corrió" },
        ],
        evidencia: [],
        guia: { grupos: [], acoplamientos: [] },
        ...harness,
        por: "reglas",
      });
      return;
    }
    if (pre.kind === "rechazar") {
      await this.finish(paseo, inspection, ticket, captain, heads, {
        veredicto: "rechazado",
        resumen: "El harness rechazó los PRs antes de llamar al Inspector.",
        contrato: [],
        hallazgos: pre.findings,
        evidencia: [],
        guia: { grupos: [], acoplamientos: [] },
        ...harness,
        por: "reglas",
      });
      return;
    }

    const contract = gathered.contract!;
    const fullDiffs = await Promise.all(gathered.prs.map((pr) => prDiff(pr.url)));
    const diffs = fullDiffs.map((diff) =>
      diff.length > DIFF_CHARS ? `${diff.slice(0, DIFF_CHARS)}\n…(diff recortado)` : diff,
    );
    const { text: agents, clones } = await agentsSection(
      gathered.prs,
      await knownCheckouts(paseo, state),
    );
    const marineros = await marineroSection(
      state.marineros(captain.id).filter((marinero) => marinero.ticketId === ticket.id),
    );
    const { inspector } = settings.roles;
    state.updateInspection(id, {
      status: "en_curso",
      heads,
      attempts: inspection.attempts + 1,
      diffHash: diffFingerprint(fullDiffs),
    });
    let agentId: string | null = null;
    try {
      await this.crew.ensureProfiles(paseo);
      const agent = await paseo.agents.create({
        // The read-only profile; agent.create.before sets the unattended mode.
        config: { provider: providerFor(settings, "inspector", inspector.model) },
        // The first PR's clone; without one, the Capitán's folder.
        cwd: clones[0] ?? captain.home,
        title: `Inspector ${ticket.id} r${inspection.round}`,
        background: true,
        prompt: inspectorPrompt({ ticket, contract, prs: gathered.prs, diffs, agents, marineros }),
        outputSchema: OUTPUT_SCHEMA,
        labels: { "captains.role": "inspector", "captains.ticket": ticket.id },
        metadata: { captains: { captain: captain.id, ticket: ticket.id } },
      });
      agentId = agent.id;
      state.updateInspection(id, { agentId });
      const result = await agent.waitForFinish(INSPECTOR_TIMEOUT_MS);
      await agent.archive().catch(() => undefined);
      if (result.status !== "idle" || !result.lastMessage) {
        throw new Error(`El Inspector no respondió (${result.error ?? result.status})`);
      }
      await this.conclude(paseo, inspection, ticket, captain, heads, harness, result.lastMessage);
    } catch (error) {
      await this.fail(paseo, id, ticket, captain, error);
    }
  }

  // Turns the Inspector's answer into the round's verdict. The harness holds the Inspector to
  // its own rules, whatever verdict it wrote.
  private async conclude(
    paseo: PaseoApi,
    inspection: Inspection,
    ticket: Ticket,
    captain: Captain,
    heads: string[],
    harness: { auditoria: string[]; dependencias: boolean },
    answer: string,
  ) {
    const parsed = verdictSchema.parse(extractJson(answer));
    const fails =
      parsed.hallazgos.some((item) => item.severidad !== "menor") ||
      parsed.contrato.some((item) => !item.cumple) ||
      parsed.evidencia.some((item) => item.material && !item.respaldada);
    await this.finish(paseo, inspection, ticket, captain, heads, {
      ...parsed,
      veredicto: fails ? "rechazado" : parsed.veredicto,
      ...harness,
      por: "inspector",
    });
  }

  private async fail(
    paseo: PaseoApi,
    id: number,
    ticket: Ticket,
    captain: Captain,
    error: unknown,
  ) {
    const state = await this.crew.state();
    console.error(`[captains] inspection ${id}: ${String(error)}`);
    state.updateInspection(id, { status: "error" });
    const latest = state.inspection(id);
    if (latest && latest.attempts >= MAX_ATTEMPTS) {
      await this.crew.tell(
        paseo,
        captain,
        `[Inspector] No pude revisar ${ticket.id} tras ${latest.attempts} intentos: ${String(error)}. Revisa los PRs y vuelve a marcar pr_abierto para otra ronda.`,
      );
    }
  }

  // A round whose plugin process ended while its Inspector ran: take the agent's answer if it
  // finished, keep waiting while it runs, and give up on it once it is stale.
  private async resume(paseo: PaseoApi, inspection: Inspection): Promise<boolean> {
    if (!inspection.agentId) return false;
    const state = await this.crew.state();
    const ticket = state.ticket(inspection.ticketId);
    const captain = ticket?.captainId ? state.captain(ticket.captainId) : null;
    if (!ticket || !captain) return false;
    const ref = paseo.agents.ref(inspection.agentId);
    const refreshed = await ref.refresh().catch(() => null);
    const status = refreshed?.agent.status;
    if (status === "running" || status === "initializing") {
      return Date.now() - Date.parse(inspection.updatedAt) < STALE_RUN_MS;
    }
    if (status !== "idle") return false;
    const result = await ref.waitForFinish(5_000).catch(() => null);
    if (!result?.lastMessage) return false;
    this.running.add(inspection.id);
    try {
      const prs = await Promise.all(ticket.prs.map((pr) => prFacts(pr.url)));
      const files = [...new Set(prs.flatMap((pr) => pr.files.map((file) => file.path)))];
      await this.conclude(
        paseo,
        inspection,
        ticket,
        captain,
        inspection.heads,
        {
          auditoria: files.filter((file) => matchesAny(file, [...MANIFESTS, ...SENSITIVE])),
          dependencias: files.some((file) => matchesAny(file, MANIFESTS)),
        },
        result.lastMessage,
      );
    } catch (error) {
      await this.fail(paseo, inspection.id, ticket, captain, error);
    } finally {
      await ref.archive().catch(() => undefined);
      this.running.delete(inspection.id);
    }
    return true;
  }

  private async finish(
    paseo: PaseoApi,
    inspection: Inspection,
    ticket: Ticket,
    captain: Captain,
    heads: string[],
    verdict: Verdict,
  ) {
    const state = await this.crew.state();
    const layout = await this.crew.layout();
    const dir = path.join(layout.bodega, ticket.id, "inspector");
    await mkdir(dir, { recursive: true });
    const base = path.join(dir, `ronda-${inspection.round}`);
    const markdown = verdictMarkdown(ticket, inspection.round, verdict);
    await writeFile(`${base}.json`, `${JSON.stringify(verdict, null, 2)}\n`);
    await writeFile(`${base}.md`, `${markdown}\n`);
    state.updateInspection(inspection.id, {
      status: verdict.veredicto,
      heads,
      verdict,
      reportPath: `${base}.md`,
    });

    if (verdict.veredicto === "rechazado") {
      state.updateTicket(ticket.id, { status: "ejecutando" });
      const findings = verdict.hallazgos
        .map(
          (item) => `- ${item.severidad}${item.archivo ? ` ${item.archivo}` : ""}: ${item.detalle}`,
        )
        .join("\n");
      await this.crew.tell(
        paseo,
        captain,
        `[Inspector] Rechazado ${ticket.id} (ronda ${inspection.round}). ${verdict.resumen}\n${findings}\nCorrige con tus Marineros en las mismas ramas y vuelve a marcar pr_abierto. Reporte completo: ${base}.md`,
      );
      return;
    }

    for (const pr of ticket.prs) {
      const facts = await prFacts(pr.url).catch(() => null);
      const files = facts?.files.map((file) => file.path) ?? null;
      await commentPr(
        pr.url,
        `${guideMarkdown(verdict, files)}\n\n_Inspector del harness Capitanes, ronda ${inspection.round}: ${verdict.resumen}_`,
      ).catch((error: unknown) => console.error("[captains] PR guide comment failed", error));
    }
    const updated = state.updateTicket(ticket.id, { status: "pr_abierto" });
    if (updated) await this.crew.requestMerge(captain, updated, verdict);
    // An approval needs nothing from the Capitán: Miguel gets the merge ask in the Buzón. It waits
    // for the Capitán's next turn instead of waking it.
    await this.crew.note(
      captain,
      `[Inspector] Aprobado ${ticket.id} (ronda ${inspection.round}). Pedí a Miguel la orden de merge en el Buzón. Reporte: ${base}.md`,
    );
  }
}
