import type { ChatPermission } from "./permission-types";

// What a permission card shows and offers. A port of the pure parts of Paseo's
// packages/app/src/agent-stream/view.tsx `PermissionRequestCard` (title, plan text, actions).

export type PermissionAction = NonNullable<ChatPermission["actions"]>[number];

const SUMMARY_LIMIT = 400;

// The plan text a plan request carries, from the provider's metadata or the tool input.
export function planOf(request: ChatPermission): string | undefined {
  const fromMetadata = request.metadata?.planText;
  if (typeof fromMetadata === "string" && fromMetadata) return fromMetadata;
  const fromInput = request.input?.plan;
  return typeof fromInput === "string" ? fromInput : undefined;
}

// The agent's own actions, or Rechazar/Permitir (Rechazar/Implementar for a plan) when it sends none.
export function actionsOf(request: ChatPermission): PermissionAction[] {
  if (request.actions && request.actions.length > 0) return request.actions;
  return [
    { id: "reject", label: "Rechazar", behavior: "deny", variant: "danger" },
    {
      id: "accept",
      label: request.kind === "plan" ? "Implementar" : "Permitir",
      behavior: "allow",
      variant: "primary",
    },
  ];
}

function clip(text: string): string {
  return text.length > SUMMARY_LIMIT ? `${text.slice(0, SUMMARY_LIMIT)}…` : text;
}

// One short line about what the tool wants to do: the command, the file or the query.
export function summaryOf(request: ChatPermission): string | undefined {
  const detail = request.detail;
  if (detail?.type === "shell") return clip(detail.command);
  if (detail?.type === "read" || detail?.type === "edit" || detail?.type === "write") {
    return detail.filePath;
  }
  if (detail?.type === "search") return clip(detail.query);
  if (detail?.type === "fetch") return detail.url;
  if (request.input && Object.keys(request.input).length > 0) {
    return clip(JSON.stringify(request.input));
  }
  return undefined;
}
