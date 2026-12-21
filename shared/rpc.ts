import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";
import { AVATAR_COLORS, AVATAR_SHAPES } from "./avatar";

// Ids end up in paths and branch names, so they stay lowercase slugs.
const slug = z
  .string()
  .trim()
  .regex(/^[a-z0-9][a-z0-9-]*$/, "Usa minúsculas, números y guiones");

const ticketId = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9][A-Za-z0-9_-]*$/, "Usa letras, números, guiones o guiones bajos");

export const captainSchema = z.object({
  id: z.string(),
  domain: z.string(),
  repo: z.string(),
  agentId: z.string().nullable(),
  createdAt: z.string(),
  // Last time the Vigía or its heartbeat wrote to this Capitán.
  wokenAt: z.string().nullable().optional(),
  avatarShape: z.string().nullable().optional(),
  avatarColor: z.string().nullable().optional(),
  // The newest Capitán message Miguel has seen in its chat.
  readAt: z.string().nullable().optional(),
});

const avatarShape = z.enum(AVATAR_SHAPES);
const avatarColor = z.enum(AVATAR_COLORS);

export const ticketSchema = z.object({
  id: z.string(),
  kind: z.string().optional(),
  source: z.string(),
  title: z.string(),
  body: z.string(),
  captainId: z.string().nullable(),
  status: z.string(),
  summary: z.string().nullable(),
  prs: z.array(z.object({ url: z.string(), title: z.string().optional() })),
  createdAt: z.string(),
  updatedAt: z.string(),
  // The latest Inspector round, if any.
  inspection: z
    .object({
      round: z.number(),
      status: z.string(),
      summary: z.string().nullable(),
      reportPath: z.string().nullable(),
    })
    .nullable()
    .optional(),
});

export const askSchema = z.object({
  id: z.string(),
  captainId: z.string().nullable(),
  ticketId: z.string().nullable(),
  kind: z.string(),
  question: z.string(),
  context: z.string().nullable(),
  options: z.array(z.string()),
  recommendation: z.string().nullable(),
  defaultOption: z.string().nullable(),
  urgent: z.boolean(),
  status: z.string(),
  answer: z.string().nullable(),
  createdAt: z.string(),
  answeredAt: z.string().nullable(),
  expiresAt: z.string().nullable(),
});

export const marineroSchema = z.object({
  agentId: z.string(),
  captainId: z.string(),
  ticketId: z.string().nullable(),
  title: z.string().nullable(),
  bodegaDir: z.string(),
  status: z.string(),
  summary: z.string().nullable(),
  branch: z.string().nullable(),
  evidence: z.array(z.string()),
  createdAt: z.string(),
  updatedAt: z.string(),
  // The estación it runs on, when it does not run on this daemon.
  serverId: z.string().nullable().optional(),
  archivedAt: z.string().nullable().optional(),
});

export const usageSchema = z.object({
  captainId: z.string().nullable(),
  role: z.string(),
  turns: z.number(),
  inputTokens: z.number(),
  outputTokens: z.number(),
  costUsd: z.number(),
});

export type CaptainView = z.infer<typeof captainSchema>;
export type TicketView = z.infer<typeof ticketSchema>;
export type AskView = z.infer<typeof askSchema>;
export type MarineroView = z.infer<typeof marineroSchema>;
export type UsageView = z.infer<typeof usageSchema>;

export const createCaptainRpc = defineRpc({
  name: "captains.captain.create",
  input: z.object({
    id: slug.describe("Nombre del Capitán, como capitan-pagos"),
    domain: slug.describe("Dominio que gobierna, como pagos"),
    repo: z.string().trim().min(1).describe("Ruta absoluta del repo del dominio"),
    avatarShape: avatarShape.optional(),
    avatarColor: avatarColor.optional(),
  }),
  output: captainSchema,
});

export const updateCaptainAvatarRpc = defineRpc({
  name: "captains.captain.avatar.update",
  input: z.object({ id: z.string(), shape: avatarShape, color: avatarColor }),
  output: captainSchema,
});

export const markCaptainReadRpc = defineRpc({
  name: "captains.captain.read.update",
  input: z.object({ id: z.string(), at: z.string() }),
  output: z.object({ ok: z.boolean() }),
});

// The app has this Capitán's chat on screen (or no longer does), so its replies don't push.
export const watchChatRpc = defineRpc({
  name: "captains.chat.watch.update",
  input: z.object({ id: z.string(), visible: z.boolean() }),
  output: z.object({ ok: z.boolean() }),
});

export const retireCaptainRpc = defineRpc({
  name: "captains.captain.retire",
  input: z.object({ id: z.string() }),
  output: z.object({ ok: z.boolean() }),
});

export const usageHistoryRpc = defineRpc({
  name: "captains.usage.history",
  input: z.object({ days: z.number().int().min(1).max(90) }),
  output: z.object({
    days: z.array(z.string()),
    rows: z.array(usageSchema.extend({ day: z.string() })),
  }),
});

// A Capitán's Marineros with what Paseo says about each right now, for the chat's side panel.
export const captainCrewRpc = defineRpc({
  name: "captains.captain.crew",
  input: z.object({ id: z.string() }),
  output: z.object({
    marineros: z.array(
      marineroSchema.extend({
        // Paseo's view, through the estación for one that runs there: null when it does not answer.
        live: z
          .object({
            status: z.string(),
            permissions: z.number(),
            model: z.string().nullable(),
            error: z.string().nullable(),
          })
          .nullable(),
      }),
    ),
  }),
});
export type CrewMember = z.infer<typeof captainCrewRpc.output>["marineros"][number];

// Miguel stops a Marinero's running turn from the crew track; on a station, through the daemon.
export const stopMarineroRpc = defineRpc({
  name: "captains.marinero.stop",
  input: z.object({ agentId: z.string().min(1) }),
  output: z.object({ ok: z.boolean() }),
});

// Bytes in (see shared/attachments.ts for the frame), where the daemon saved them out.
export const uploadAttachmentRpc = defineRpc({
  name: "captains.attachment.upload",
  input: z.instanceof(Uint8Array),
  output: z.object({ path: z.string(), name: z.string(), size: z.number() }),
});

// The bytes of one saved attachment, as base64: only paths inside <root>/attachments are read.
export const readAttachmentRpc = defineRpc({
  name: "captains.attachment.read",
  input: z.object({ path: z.string().min(1) }),
  output: z.object({ name: z.string(), mimeType: z.string(), data: z.string() }),
});

// The composer text of a Capitán's chat, kept by the daemon so it survives reloads on every device.
// An empty text deletes the draft.
export const readDraftRpc = defineRpc({
  name: "captains.draft.read",
  input: z.object({ captainId: slug }),
  output: z.object({ text: z.string() }),
});

export const writeDraftRpc = defineRpc({
  name: "captains.draft.write",
  input: z.object({ captainId: slug, text: z.string().max(200_000) }),
  output: z.object({ ok: z.boolean() }),
});

// The files and directories of a Capitán's repo that match what Miguel typed after `@`, best first,
// as paths relative to the repo and never outside it. The plugin client cannot reach the daemon's
// directory search, so the plugin daemon runs it. Read-only; the daemon caps the list.
export const searchFilesRpc = defineRpc({
  name: "captains.files.search",
  input: z.object({
    captainId: slug,
    query: z.string().max(300),
  }),
  output: z.object({
    entries: z.array(z.object({ path: z.string(), kind: z.enum(["file", "directory"]) })),
  }),
});

export const createTicketRpc = defineRpc({
  name: "captains.ticket.create",
  input: z.object({
    // Without a Capitán, the Práctico routes the ticket.
    captainId: slug.optional(),
    labels: z.array(z.string().trim().min(1)).default([]),
    id: ticketId,
    title: z.string().trim().min(1),
    body: z.string().trim().default(""),
    idempotencyKey: z.string().trim().min(1).optional(),
    // spike: Flujo B, exploration that ends in an RFC instead of a PR.
    kind: z.enum(["ticket", "spike"]).default("ticket"),
  }),
  output: z.object({ ticket: ticketSchema, created: z.boolean() }),
});

export const answerAskRpc = defineRpc({
  name: "captains.ask.answer",
  input: z.object({ id: z.string(), answer: z.string().trim().min(1) }),
  output: askSchema,
});

export const overviewRpc = defineRpc({
  name: "captains.overview",
  input: z.object({}),
  output: z.object({
    captains: z.array(
      captainSchema.extend({
        agentStatus: z.string().nullable(),
        // Set while the agent waits on a permission or a question. Its status stays "running".
        waitingOn: z.enum(["permission", "question"]).nullable().optional(),
        marineros: z.number(),
        // The latest message in its chat, for the sidebar preview.
        lastMessage: z
          .object({
            text: z.string(),
            at: z.string(),
            from: z.enum(["captain", "miguel", "harness"]),
          })
          .nullable()
          .optional(),
      }),
    ),
    tickets: z.array(ticketSchema),
    asks: z.array(askSchema),
    marineros: z.array(marineroSchema),
    usageToday: z.array(usageSchema),
    budget: z.object({
      mode: z.string(),
      perCaptainPerDay: z.number().nullable(),
      perDay: z.number().nullable(),
    }),
  }),
});

export type Overview = z.infer<typeof overviewRpc.output>;
