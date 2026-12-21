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

// The context window Claude Code gives the Capitán (CLAUDE_CODE_AUTO_COMPACT_WINDOW). Without it
// Claude Code compacts near the model's whole window (400K on Opus), and every call rereads that
// context. Claude Code compacts 33K below this window, so 170K compacts near 137K. It ignores values
// under 100K. Null leaves the model's window.
const capitanRoleSchema = roleSchema.extend({
  contextWindowTokens: z.number().int().min(100_000).nullable().default(170_000),
});

// A null limit means no limit. The unit of each limit follows `mode`.
const budgetSchema = z.object({
  mode: z.enum(["tokens", "usd", "runs"]).default("tokens"),
  perCaptainPerDay: z.number().positive().nullable().default(null),
  perDay: z.number().positive().nullable().default(null),
  maxConcurrentAgents: z.number().int().positive().default(8),
  // Models a Marinero may run on. Empty: any model.
  allowedModels: z.array(z.string().min(1)).default([]),
  // Free memory and disk a new Marinero must leave on the host: builds in worktrees fill both.
  minFreeMemoryMb: z.number().int().nonnegative().default(1024),
  minFreeDiskGb: z.number().nonnegative().default(5),
});

// How a Capitán hears from its Marineros. native: Paseo's subscription wakes it on every event.
// vigia: the plugin batches routine results and wakes it at once on failures, blocks and
// change requests, plus a heartbeat while it has tickets in flight.
const wakeSchema = z.object({
  mode: z.enum(["native", "vigia"]).default("native"),
  batchSize: z.number().int().positive().default(3),
  windowMinutes: z.number().positive().default(10),
  heartbeatMinutes: z.number().positive().default(30),
});

// What a ticket must pass before Miguel sees its merge ask.
const verificationSchema = z.object({
  inspector: z.boolean().default(true),
  // Changed lines per PR, lockfiles and snapshots aside. Past this the PR must be split.
  maxPrLines: z.number().int().positive().default(500),
  ciTimeoutMinutes: z.number().positive().default(30),
});

// CAPTAINS_ROOT, or a harness folder in the home directory. Only the daemon's plugin process
// resolves this: the client bundle may have no `process` (its values come from the daemon), and
// there the default is a relative name, never a literal "~".
const proc = typeof process === "undefined" ? undefined : process;
const home = (proc?.getBuiltinModule?.("os") as { homedir(): string } | undefined)?.homedir();
const DEFAULT_ROOT = proc?.env.CAPTAINS_ROOT || (home ? `${home}/harness` : "harness");

// Fleets: one whole harness per host. With a name, a station must declare the same name in its
// host metadata (captains.fleet) before a Marinero launches there.
const fleetSchema = z.object({ name: z.string().min(1).optional() });

// Push notifications leave through the Expo push service. With hideBody they carry a generic
// body; the text stays in the Buzón.
const notificationsSchema = z.object({ hideBody: z.boolean().default(true) });

export const captainsSettings = defineSettings({
  id: "captains",
  scope: "host",
  version: 1,
  schema: z.object({
    root: z.string().min(1).default(DEFAULT_ROOT),
    // Days the Bodega keeps the artifacts of a closed ticket.
    bodegaRetentionDays: z.number().int().positive().default(30),
    payment: z.enum(["subscription", "api"]).default("subscription"),
    budget: budgetSchema.default(budgetSchema.parse({})),
    wake: wakeSchema.default(wakeSchema.parse({})),
    verification: verificationSchema.default(verificationSchema.parse({})),
    fleet: fleetSchema.default({}),
    notifications: notificationsSchema.default(notificationsSchema.parse({})),
    roles: z
      .object({
        practico: roleSchema,
        capitan: capitanRoleSchema,
        marinero: roleSchema,
        inspector: roleSchema,
      })
      .default({
        practico: { provider: "claude", model: "claude-haiku-5-5" },
        capitan: { provider: "claude", model: "claude-opus-5-5", contextWindowTokens: 170_000 },
        marinero: { provider: "claude", model: "claude-sonnet-5-5" },
        inspector: { provider: "claude", model: "claude-opus-5-5" },
      }),
  }),
});

export type CaptainsSettings = z.infer<typeof captainsSettings.schema>;
