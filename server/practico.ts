import { readFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import type { CaptainsSettings } from "../shared/settings";
import type { PaseoApi } from "./crew";
import { extractJson } from "./json";
import { resolveAttendedMode } from "./profiles";
import type { Captain, Ticket } from "./state";

// The Práctico routes a ticket to one Capitán. Fixed rules first; a short-lived agent only for the
// tickets the rules cannot assign to a single Capitán; Miguel when the agent cannot either.

export type Route =
  // pinned: the ticket named this Capitán, so it is not rebalanced within its domain.
  | {
      kind: "captain";
      captain: Captain;
      by: "rules" | "practico";
      reason: string;
      pinned?: boolean;
    }
  | { kind: "ask"; reason: string };

const PRACTICO_TIMEOUT_MS = 3 * 60_000;
const DIGEST_CHARS = 1500;

function words(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .split(/[^a-z0-9-]+/)
      .filter(Boolean),
  );
}

function normalize(text: string) {
  return words(text).values().next().value ?? "";
}

// A label naming a Capitán decides; then a label naming a domain; then the domain named in the
// ticket text, when it points at exactly one domain. A domain may have several Capitanes: the
// caller balances among them. With a single Capitán there is nothing to decide.
export function routeByRules(ticket: Ticket, labels: string[], captains: Captain[]): Route | null {
  if (captains.length === 0) return { kind: "ask", reason: "No hay Capitanes dados de alta" };
  if (captains.length === 1) {
    return { kind: "captain", captain: captains[0], by: "rules", reason: "único Capitán" };
  }
  const tags = new Set(labels.map(normalize));
  const byId = captains.filter((captain) => tags.has(normalize(captain.id)));
  if (byId.length === 1) {
    return {
      kind: "captain",
      captain: byId[0],
      by: "rules",
      reason: "etiqueta del ticket",
      pinned: true,
    };
  }
  const oneDomain = (matches: Captain[]) =>
    matches.length > 0 && new Set(matches.map((captain) => captain.domain)).size === 1;
  const byLabel = captains.filter((captain) => tags.has(normalize(captain.domain)));
  if (oneDomain(byLabel)) {
    return { kind: "captain", captain: byLabel[0], by: "rules", reason: "dominio en la etiqueta" };
  }
  const text = words(`${ticket.title} ${ticket.body}`);
  const byText = captains.filter((captain) => text.has(normalize(captain.domain)));
  if (oneDomain(byText)) {
    return { kind: "captain", captain: byText[0], by: "rules", reason: "dominio en el texto" };
  }
  return null;
}

const answerSchema = z.object({ captain: z.string().nullable(), reason: z.string() });

export function parseAnswer(text: string) {
  return answerSchema.parse(extractJson(text));
}

const OUTPUT_SCHEMA = {
  type: "object",
  properties: {
    captain: { type: ["string", "null"] },
    reason: { type: "string" },
  },
  required: ["captain", "reason"],
  additionalProperties: false,
};

async function digestOf(bitacora: string, domain: string) {
  try {
    const text = await readFile(path.join(bitacora, "domains", domain, "digest.md"), "utf8");
    return text.slice(0, DIGEST_CHARS);
  } catch {
    return "(sin digest)";
  }
}

export async function routeWithPractico(input: {
  paseo: PaseoApi;
  settings: CaptainsSettings;
  bitacora: string;
  ticket: Ticket;
  labels: string[];
  captains: Captain[];
}): Promise<Route> {
  const { paseo, settings, bitacora, ticket, labels, captains } = input;
  const domains = await Promise.all(
    captains.map(
      async (captain) =>
        `## ${captain.id} (dominio ${captain.domain})\n${await digestOf(bitacora, captain.domain)}`,
    ),
  );
  const prompt = `Eres el Práctico del harness Capitanes. Decide qué Capitán es dueño de este ticket: el que gobierna el dominio donde vive la mayor parte del cambio. No uses herramientas; responde solo con el JSON pedido.

Si el ticket no corresponde a ningún Capitán, o está repartido entre dominios de forma que ninguno es claramente el dueño, responde captain null y explica por qué en reason: Miguel decidirá.

# Ticket ${ticket.id}: ${ticket.title}
Etiquetas: ${labels.join(", ") || "ninguna"}

${ticket.body || "(sin descripción)"}

# Capitanes
${domains.join("\n\n")}`;
  const { practico } = settings.roles;
  // It needs no tools: in an asking mode a tool request stops the turn unanswered.
  const modeId = await resolveAttendedMode(paseo, practico.provider);
  const agent = await paseo.agents.create({
    config: {
      provider: `${practico.provider}/${practico.model}`,
      ...(modeId ? { modeId } : {}),
    },
    cwd: bitacora,
    title: `Práctico ${ticket.id}`,
    background: true,
    prompt,
    outputSchema: OUTPUT_SCHEMA,
    labels: { "captains.role": "practico", "captains.ticket": ticket.id },
    metadata: { captains: { role: "practico", ticket: ticket.id } },
  });
  try {
    const result = await agent.waitForFinish(PRACTICO_TIMEOUT_MS);
    if (result.status !== "idle" || !result.lastMessage) {
      return { kind: "ask", reason: `El Práctico no respondió (${result.error ?? result.status})` };
    }
    const answer = parseAnswer(result.lastMessage);
    const captain = captains.find((candidate) => candidate.id === answer.captain);
    return captain
      ? { kind: "captain", captain, by: "practico", reason: answer.reason }
      : { kind: "ask", reason: answer.reason };
  } finally {
    await agent.archive().catch(() => undefined);
  }
}
