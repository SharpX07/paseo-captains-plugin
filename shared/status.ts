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
  }),
});

export type CaptainsStatus = z.infer<typeof statusRpc.output>;
