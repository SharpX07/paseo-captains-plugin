import { defineSettings } from "@getpaseo/plugin";
import { z } from "zod";

export const ROLES = ["practico", "capitan", "marinero", "inspector"] as const;
export type Role = (typeof ROLES)[number];

export const ROLE_LABELS: Record<Role, string> = {
  practico: "Práctico",
  capitan: "Capitán",
  marinero: "Marinero",
  inspector: "Inspector",
};

const roleSchema = z.object({
  provider: z.string().min(1),
  model: z.string().min(1),
});

// A null limit means no limit. The unit of each limit follows `mode`.
const budgetSchema = z.object({
  mode: z.enum(["tokens", "usd", "runs"]).default("tokens"),
  perCaptainPerDay: z.number().positive().nullable().default(null),
  perDay: z.number().positive().nullable().default(null),
  maxConcurrentAgents: z.number().int().positive().default(8),
  // Models a Marinero may run on. Empty: any model.
  allowedModels: z.array(z.string().min(1)).default([]),
});

export const captainsSettings = defineSettings({
  id: "captains",
  scope: "host",
  version: 1,
  schema: z.object({
    root: z.string().min(1).default("/var/harness"),
    payment: z.enum(["subscription", "api"]).default("subscription"),
    budget: budgetSchema.default(budgetSchema.parse({})),
    roles: z
      .object({
        practico: roleSchema,
        capitan: roleSchema,
        marinero: roleSchema,
        inspector: roleSchema,
      })
      .default({
        practico: { provider: "claude", model: "claude-haiku-5-5" },
        capitan: { provider: "claude", model: "claude-opus-5-5" },
        marinero: { provider: "claude", model: "claude-sonnet-5-5" },
        inspector: { provider: "claude", model: "claude-opus-5-5" },
      }),
  }),
});

export type CaptainsSettings = z.infer<typeof captainsSettings.schema>;
