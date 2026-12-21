import type { usePaseo } from "@getpaseo/plugin/client";

type AgentRef = ReturnType<ReturnType<typeof usePaseo>["agents"]["ref"]>;

// The daemon's own request, kept whole: `kind`, `input`, `actions`, `detail` and `metadata` decide
// what the card shows (a question form, a plan, the agent's own actions).
export type ChatPermission = NonNullable<AgentRef["pendingPermissions"]>[number];

// What `respondToPermission` takes: allow with `updatedInput` (a question's answers) or deny.
export type PermissionResponse = Parameters<AgentRef["respondToPermission"]>[0]["response"];
