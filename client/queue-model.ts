import type { PaseoAgentQueueItem } from "@getpaseo/client";
import { shortAttachmentName, splitAttachmentPaths } from "../shared/attachments";

// What the queue tray draws for one queued message. Mirrors Paseo's presentQueue
// (packages/app/src/composer/queue/view.ts), minus the senders the Capitán chat never has.
export interface QueueRowView {
  id: string;
  /** Who queued it. Null for Miguel's own messages. */
  label: string | null;
  preview: string;
  /** Names of the files the message carries, from its `Path:` lines. */
  files: string[];
  /** Only Miguel's own messages can go back to the draft. */
  canEdit: boolean;
  /** The host is already sending it, or a withdraw/promote for it is in flight. */
  disabled: boolean;
}

export interface QueueView {
  /** In send order: the first row goes next. */
  rows: QueueRowView[];
  /** Shown when the host holds the queue until Miguel sends something. */
  notice: string | null;
}

const NOTIFICATION_LABELS = {
  finished: "terminó",
  errored: "falló",
  "permission-required": "pide un permiso",
  closed: "se cerró",
} as const;

function senderLabel(item: PaseoAgentQueueItem): string | null {
  const { sender } = item;
  if (sender.kind === "user") return null;
  if (sender.kind === "change_request_update") return "Actualización del change request";
  const who = sender.title || sender.agentId.slice(0, 8);
  if (sender.kind === "agent_message") return `Mensaje de ${who}`;
  return `${who} ${NOTIFICATION_LABELS[sender.event]}`;
}

export function presentQueue(
  items: readonly PaseoAgentQueueItem[],
  held: boolean,
  busy: ReadonlySet<string>,
): QueueView {
  const rows = items.map((item) => {
    const { text, paths } = splitAttachmentPaths(item.text);
    // Messages written for agents open with blank lines and markup; run them together.
    const preview = item.sender.kind === "user" ? text : text.replace(/\s+/g, " ").trim();
    return {
      id: item.id,
      label: senderLabel(item),
      preview: preview || item.text.trim(),
      files: paths.map(shortAttachmentName),
      canEdit: item.sender.kind === "user",
      disabled: item.state === "dispatching" || busy.has(item.id),
    };
  });
  return {
    rows,
    notice: held && rows.length > 0 ? "Cola en pausa hasta que envíes un mensaje" : null,
  };
}

/** A withdrawn message split for the composer: its text, and the files its `Path:` lines name. */
export function restoredMessage(text: string): { text: string; paths: string[] } {
  return splitAttachmentPaths(text);
}

/** The composer text after a withdrawn message comes back: it goes first, the draft stays. */
export function restoreIntoDraft(draft: string, restored: string): string {
  if (!restored) return draft;
  return draft.trim() ? `${restored}\n\n${draft}` : restored;
}
