// Adaptado de paseo-bots (MIT): shared/notify.ts

// When a Capitán's reply becomes a push. The Capitán runs in a background workspace, which Paseo
// leaves out of its own notifications, so the plugin sends them. Pure, so the rules are tested.

/** A reply that only says "nothing to report" never notifies. */
const SILENT_REPLY = /^\s*(?:NO_REPLY|\[SILENT\]|HEARTBEAT_OK|\[NO_REPLY\])\s*\.?\s*$/i;

export function isSilentReply(text: string): boolean {
  return !text.trim() || SILENT_REPLY.test(text);
}

/** Paseo cuts notification bodies at 500 characters; ours stay readable well before that. */
const BODY_CHARS = 280;

/** A reply as one plain line: no markdown markers, code fences or runs of whitespace. */
export function replyExcerpt(text: string, max = BODY_CHARS): string {
  const plain = text
    .replace(/```[\s\S]*?(```|$)/g, " ")
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/^\s{0,3}(#{1,6}|>|[-*+]|\d+[.)])\s+/gm, "")
    .replace(/(\*\*|__|\*|_|~~|`)/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return plain.length > max ? `${plain.slice(0, max - 1).trimEnd()}…` : plain;
}

export const GENERIC_REPLY_BODY = "Abre su chat para leerla.";
export const GENERIC_FAILED_BODY = "Abre su chat para ver el error.";

export interface ReplyNotificationInput {
  captainId: string;
  outcome: "completed" | "failed" | "canceled";
  reply: string;
  error?: string | null;
  /** Identifies the turn, so a repeated hook can't notify twice. */
  turnId: string | null;
  /** With hideBody the push carries no text from the chat. */
  hideBody: boolean;
}

export interface ReplyNotification {
  title: string;
  body: string;
  key: string;
  open: { type: "screen"; screenId: string; params: Record<string, string> };
}

export function replyNotification(input: ReplyNotificationInput): ReplyNotification | null {
  if (input.outcome === "canceled") return null;
  const failed = input.outcome === "failed";
  if (!failed && isSilentReply(input.reply)) return null;
  const text = failed
    ? `No pudo terminar${input.error ? `: ${replyExcerpt(input.error, 200)}` : "."}`
    : replyExcerpt(input.reply);
  const generic = failed ? GENERIC_FAILED_BODY : GENERIC_REPLY_BODY;
  return {
    title: failed ? `${input.captainId} falló` : `${input.captainId} respondió`,
    body: input.hideBody ? generic : text,
    key: `reply:${input.captainId}:${input.turnId ?? replyExcerpt(input.reply, 40)}`.slice(0, 200),
    open: { type: "screen", screenId: "chat", params: { id: input.captainId } },
  };
}

export interface TurnEntry {
  turnId?: string;
  item: { type: string; text?: unknown };
}

// The Capitán's final words in one turn: its last assistant message with that turnId.
export function lastReply(entries: readonly TurnEntry[], turnId: string | null): string {
  for (const entry of entries.toReversed()) {
    if (turnId && entry.turnId && entry.turnId !== turnId) continue;
    const { type, text } = entry.item;
    if (type === "assistant_message" && typeof text === "string" && text.trim()) return text;
  }
  return "";
}

/** A chat the app reported on screen counts as watched for this long without another report. */
export const WATCHED_MS = 45_000;

/** The Capitán chats open on some screen right now, so their replies don't notify. */
export class ChatWatch {
  private readonly watched = new Map<string, number>();
  private readonly now: () => number;

  constructor(now: () => number = Date.now) {
    this.now = now;
  }

  report(captainId: string, visible: boolean): void {
    if (!visible) {
      this.watched.delete(captainId);
      return;
    }
    this.watched.set(captainId, this.now());
  }

  isWatched(captainId: string): boolean {
    const seenAt = this.watched.get(captainId);
    return seenAt !== undefined && this.now() - seenAt <= WATCHED_MS;
  }
}
