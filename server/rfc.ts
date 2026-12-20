import { z } from "zod";

// What a spike delivers (Flujo B): options with their trade-offs, a recommendation and, for each
// option, the tickets it breaks into. Miguel picks an option in the Buzón; its tickets enter
// Flujo A with the RFC as their input.

export const RFC_NONE = "Ninguna";

const proposedTicketSchema = z.object({
  id: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9][A-Za-z0-9_-]*$/, "Usa letras, números, guiones o guiones bajos"),
  title: z.string().trim().min(1),
  body: z.string().trim().min(1),
});

export const rfcOptionSchema = z.object({
  name: z.string().trim().min(1).max(60),
  summary: z.string().trim().min(1),
  pros: z.array(z.string().trim().min(1)).default([]),
  cons: z.array(z.string().trim().min(1)).default([]),
  tickets: z.array(proposedTicketSchema).min(1),
});

export const rfcSchema = z.object({
  title: z.string().trim().min(1),
  context: z.string().trim().min(1),
  findings: z.array(z.string().trim().min(1)).default([]),
  options: z.array(rfcOptionSchema).min(1).max(4),
  recommendation: z.string().trim().min(1).describe("El nombre exacto de una de las opciones"),
  evidence: z.array(z.string().trim().min(1)).default([]),
});
export type Rfc = z.infer<typeof rfcSchema>;

export function rfcPath(ticketId: string) {
  return `rfcs/${ticketId}.md`;
}

export function rfcMarkdown(ticketId: string, captainId: string, rfc: Rfc): string {
  const lines = [
    `# RFC ${ticketId}: ${rfc.title}`,
    "",
    `Capitán: ${captainId}. Recomendación: **${rfc.recommendation}**.`,
    "",
    "## Contexto",
    "",
    rfc.context,
  ];
  if (rfc.findings.length > 0) {
    lines.push("", "## Hallazgos", "", ...rfc.findings.map((item) => `- ${item}`));
  }
  for (const option of rfc.options) {
    lines.push("", `## Opción: ${option.name}`, "", option.summary);
    if (option.pros.length > 0)
      lines.push("", "A favor:", ...option.pros.map((item) => `- ${item}`));
    if (option.cons.length > 0)
      lines.push("", "En contra:", ...option.cons.map((item) => `- ${item}`));
    lines.push(
      "",
      "Tickets:",
      ...option.tickets.map((ticket) => `- **${ticket.id}** ${ticket.title}: ${ticket.body}`),
    );
  }
  if (rfc.evidence.length > 0) {
    lines.push("", "## Evidencia", "", ...rfc.evidence.map((item) => `- ${item}`));
  }
  return `${lines.join("\n")}\n`;
}
