import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";

const checkSchema = z.object({
  ok: z.boolean(),
  detail: z.string(),
});

export const statusRpc = defineRpc({
  name: "captains.status",
  input: z.object({}),
  output: z.object({
    root: z.string(),
    bitacora: checkSchema.extend({ path: z.string(), head: z.string().nullable() }),
    bodega: checkSchema.extend({ path: z.string() }),
    state: checkSchema.extend({
      path: z.string(),
      schemaVersion: z.number(),
      counts: z.record(z.string(), z.number()),
    }),
    // What the Capitanía measures before it lets a Marinero start on this host.
    capacity: z
      .object({
        captains: z.number(),
        marineros: z.number(),
        limit: z.number(),
        freeMemoryMb: z.number(),
        minFreeMemoryMb: z.number(),
        freeDiskGb: z.number(),
        minFreeDiskGb: z.number(),
      })
      .optional(),
    stations: z
      .array(
        z.object({
          serverId: z.string(),
          label: z.string(),
          busy: z.number(),
          maxMarineros: z.number(),
        }),
      )
      .optional(),
    // What keeps this fleet's data on this host.
    privacy: z
      .object({
        fleet: z.string().nullable(),
        hideBody: z.boolean(),
        bitacoraRemotes: z.array(z.string()),
        // Connected hosts that are not stations of this fleet.
        foreignHosts: z.array(
          z.object({
            label: z.string(),
            reason: z.string(),
            severity: z.enum(["warning", "danger"]),
          }),
        ),
      })
      .optional(),
    config: z
      .object({
        wakeMode: z.string(),
        heartbeatMinutes: z.number(),
        inspector: z.boolean(),
        payment: z.string(),
        roles: z.array(z.object({ role: z.string(), provider: z.string(), model: z.string() })),
      })
      .optional(),
  }),
});

export type CaptainsStatus = z.infer<typeof statusRpc.output>;
