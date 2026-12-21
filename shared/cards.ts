// Adaptado de paseo-bots (MIT): shared/interaction.ts
import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";

// Interactive cards: the Capitán shows one in its chat with show_card (confirm, choose, fill a
// form, review a draft) and Miguel's answer comes back to it as a message. Pure, so it is tested.

const Key = z.string().regex(/^[A-Za-z][A-Za-z0-9_-]{0,63}$/);
const Label = z.string().trim().min(1).max(160);
const Option = z.object({ id: Key, label: Label, description: z.string().max(500).optional() });
const Field = z.discriminatedUnion("kind", [
  z.object({
    id: Key,
    label: Label,
    kind: z.enum(["text", "textarea"]),
    required: z.boolean().default(false),
    value: z.string().max(8000).default(""),
    placeholder: z.string().max(200).optional(),
  }),
  z.object({
    id: Key,
    label: Label,
    kind: z.literal("select"),
    required: z.boolean().default(false),
    options: z.array(Label).min(1).max(20),
    value: z.string().max(160).default(""),
  }),
]);
export type CardField = z.infer<typeof Field>;

const Common = { title: Label, description: z.string().max(2000).default("") };
export const CardSpecSchema = z.discriminatedUnion("kind", [
  z.object({
    ...Common,
    kind: z.literal("confirm"),
    preview: z.string().max(30_000).default(""),
    actions: z
      .array(z.object({ id: Key, label: Label, primary: z.boolean().default(false) }))
      .min(1)
      .max(4),
  }),
  z.object({
    ...Common,
    kind: z.literal("choice"),
    options: z.array(Option).min(1).max(20),
    multiple: z.boolean().default(false),
  }),
  z.object({ ...Common, kind: z.literal("form"), fields: z.array(Field).min(1).max(12) }),
  z.object({
    ...Common,
    kind: z.literal("draft"),
    text: z.string().min(1).max(50_000),
    fields: z.array(Field).max(8).default([]),
  }),
]);
export type CardSpec = z.infer<typeof CardSpecSchema>;

export const CardResponseSchema = z.object({
  action: Key,
  values: z.record(z.string(), z.string().max(8000)).default({}),
  selected: z.array(Key).max(20).default([]),
  text: z.string().max(50_000).default(""),
});
export type CardResponse = z.infer<typeof CardResponseSchema>;

export const CardIdSchema = z.string().regex(/^c-[a-f0-9]{24}$/);
export const CardSchema = z.object({
  id: CardIdSchema,
  captainId: z.string(),
  agentId: z.string(),
  spec: CardSpecSchema,
  status: z.enum(["pending", "answered", "dismissed"]),
  response: CardResponseSchema.nullable(),
  createdAt: z.string(),
  resolvedAt: z.string().nullable(),
});
export type Card = z.infer<typeof CardSchema>;

export const cardGetRpc = defineRpc({
  name: "captains.card.get",
  input: z.object({ id: CardIdSchema }),
  output: z.object({ card: CardSchema.nullable() }),
});

export const cardRespondRpc = defineRpc({
  name: "captains.card.respond",
  input: z.object({ id: CardIdSchema, response: CardResponseSchema }),
  output: z.object({ card: CardSchema }),
});

/** What the answer starts at, before Miguel touches it: the fields' and the draft's values. */
export function initialResponse(spec: CardSpec): CardResponse {
  const fields = spec.kind === "form" || spec.kind === "draft" ? spec.fields : [];
  return {
    action: "submit",
    values: Object.fromEntries(fields.map((field) => [field.id, field.value])),
    selected: [],
    text: spec.kind === "draft" ? spec.text : "",
  };
}

function checkAction(spec: CardSpec, action: string) {
  if (spec.kind === "confirm") {
    if (!spec.actions.some((entry) => entry.id === action)) {
      throw new Error("Elige una de las acciones de la tarjeta.");
    }
  } else if (action !== "submit") throw new Error("Esta tarjeta solo acepta enviar.");
}

function checkChoice(spec: Extract<CardSpec, { kind: "choice" }>, selected: string[]) {
  const ids = new Set(spec.options.map((option) => option.id));
  if (selected.length === 0) throw new Error("Elige al menos una opción.");
  if (!spec.multiple && selected.length !== 1) throw new Error("Elige una sola opción.");
  if (selected.some((id) => !ids.has(id))) throw new Error("Esa opción no existe.");
}

function fieldValues(fields: readonly CardField[], input: Record<string, string>) {
  const values: Record<string, string> = {};
  for (const field of fields) {
    const value = input[field.id] ?? "";
    if (field.required && !value.trim()) throw new Error(`Falta «${field.label}».`);
    if (field.kind === "select" && value && !field.options.includes(value)) {
      throw new Error(`Elige un valor de la lista para «${field.label}».`);
    }
    values[field.id] = value;
  }
  return values;
}

/** Checks an answer against the stored card, never against a spec the client sends. */
export function validateResponse(spec: CardSpec, input: unknown): CardResponse {
  const response = CardResponseSchema.parse(input);
  if (response.action === "dismiss")
    return { action: "dismiss", values: {}, selected: [], text: "" };
  checkAction(spec, response.action);
  if (spec.kind === "choice") checkChoice(spec, response.selected);
  const fields = spec.kind === "form" || spec.kind === "draft" ? spec.fields : [];
  const values = fieldValues(fields, response.values);
  if (spec.kind === "draft" && !response.text.trim()) throw new Error("El borrador está vacío.");
  return {
    action: response.action,
    values,
    selected: spec.kind === "choice" ? [...response.selected].sort() : [],
    text: spec.kind === "draft" ? response.text : "",
  };
}

/** The message the Capitán receives with Miguel's answer. */
export function replyText(card: Card, response: CardResponse): string {
  const { spec } = card;
  if (response.action === "dismiss") {
    return `[Tarjeta] Miguel descartó «${spec.title}» (${card.id}). No hagas la acción que proponía.`;
  }
  const lines = [`[Tarjeta] Miguel respondió «${spec.title}» (${card.id}).`];
  if (spec.kind === "confirm") {
    const action = spec.actions.find((entry) => entry.id === response.action);
    lines.push(`Acción: ${action?.label ?? response.action}`);
  }
  if (spec.kind === "choice") {
    const labels = spec.options.filter((option) => response.selected.includes(option.id));
    lines.push(`Eligió: ${labels.map((option) => option.label).join(", ")}`);
  }
  if (spec.kind === "form" || spec.kind === "draft") {
    for (const field of spec.fields) {
      lines.push(`${field.label}: ${response.values[field.id] || "(vacío)"}`);
    }
  }
  if (spec.kind === "draft") lines.push("", "Borrador aprobado:", response.text);
  lines.push("", "La respuesta no autoriza nada más allá de lo que mostraba la tarjeta.");
  return lines.join("\n");
}

/** One line of what was answered, for a card that is no longer pending. */
export function answerSummary(card: Card): string {
  const { spec, response } = card;
  if (card.status === "dismissed" || !response) return "Descartada";
  if (spec.kind === "confirm") {
    return spec.actions.find((action) => action.id === response.action)?.label ?? response.action;
  }
  if (spec.kind === "choice") {
    const chosen = spec.options.filter((option) => response.selected.includes(option.id));
    return chosen.map((option) => option.label).join(", ");
  }
  return spec.kind === "draft" ? "Borrador aprobado" : "Respuestas enviadas";
}

/** The card a completed show_card call created, from its tool output. */
export function cardIdOf(output: unknown): string | null {
  const text = typeof output === "string" ? output : JSON.stringify(output ?? "");
  // The id may sit inside a JSON string of the tool's text content, with escaped quotes.
  const match = /cardId\\*"\s*:\s*\\*"(c-[a-f0-9]{24})/.exec(text);
  return match?.[1] ?? null;
}
