import { splitHarnessMessage } from "../shared/messages";

// The slice of a timeline entry the chat reads. Kept structural so it matches the client's types.
export interface ChatEntry {
  item: { type: string; [key: string]: unknown };
  timestamp: string;
  seqStart: number;
}

export type ChatRow =
  | {
      kind: "message";
      key: string;
      from: "miguel" | "captain";
      text: string;
      at: string;
      // The first and last bubble of a run from the same sender: the tail and the avatar go there.
      first: boolean;
      last: boolean;
      pending?: boolean;
    }
  | { kind: "event"; key: string; tag: string; text: string; at: string }
  | { kind: "tools"; key: string; calls: { key: string; name: string }[]; running: boolean }
  | { kind: "time"; key: string; at: string }
  | { kind: "error"; key: string; text: string };

export interface PendingMessage {
  key: string;
  text: string;
  at: string;
}

// A separator goes above a message that comes this long after the previous one.
const TIME_GAP_MS = 20 * 60_000;

function toolName(item: ChatEntry["item"]) {
  const mcp = item.mcp as { server?: string; tool?: string } | undefined;
  if (mcp?.tool) return mcp.tool;
  return typeof item.name === "string" ? item.name : "herramienta";
}

function rowFor(entry: ChatEntry): ChatRow | null {
  const { item } = entry;
  const key = String(entry.seqStart);
  const text = typeof item.text === "string" ? item.text : "";
  switch (item.type) {
    case "user_message": {
      const { tag, body } = splitHarnessMessage(text);
      if (tag) return { kind: "event", key, tag, text: body, at: entry.timestamp };
      return {
        kind: "message",
        key,
        from: "miguel",
        text,
        at: entry.timestamp,
        first: true,
        last: true,
      };
    }
    case "assistant_message":
      if (!text.trim()) return null;
      return {
        kind: "message",
        key,
        from: "captain",
        text,
        at: entry.timestamp,
        first: true,
        last: true,
      };
    case "tool_call":
      return {
        kind: "tools",
        key,
        calls: [{ key, name: toolName(item) }],
        running: item.status === "running",
      };
    case "error":
      return { kind: "error", key, text: String(item.message ?? "Error") };
    case "notification":
      return {
        kind: "event",
        key,
        tag: "Paseo",
        text: String(item.message ?? ""),
        at: entry.timestamp,
      };
    default:
      return null;
  }
}

function needsTime(previousAt: string | null, at: string) {
  if (!previousAt) return true;
  return new Date(at).getTime() - new Date(previousAt).getTime() > TIME_GAP_MS;
}

// Turns timeline entries into chat rows: consecutive tool calls fold into one line, reasoning and
// other internals stay out, and runs of bubbles from one sender are marked for grouping.
export function buildChat(entries: readonly ChatEntry[], pending: readonly PendingMessage[]) {
  const rows: ChatRow[] = [];
  let lastAt: string | null = null;
  const push = (row: ChatRow) => {
    const previous = rows.at(-1);
    if (row.kind === "tools" && previous?.kind === "tools") {
      previous.calls.push(...row.calls);
      previous.running ||= row.running;
      return;
    }
    if (row.kind === "message" || row.kind === "event") {
      if (needsTime(lastAt, row.at)) rows.push({ kind: "time", key: `t${row.key}`, at: row.at });
      lastAt = row.at;
    }
    rows.push(row);
  };
  for (const entry of entries) {
    const row = rowFor(entry);
    if (row) push(row);
  }
  for (const message of pending) {
    push({ kind: "message", from: "miguel", first: true, last: true, pending: true, ...message });
  }
  markRuns(rows);
  return rows;
}

function markRuns(rows: ChatRow[]) {
  for (let index = 0; index < rows.length; index += 1) {
    const row = rows[index];
    if (row.kind !== "message") continue;
    const before = rows[index - 1];
    const after = rows[index + 1];
    row.first = !(before?.kind === "message" && before.from === row.from);
    row.last = !(after?.kind === "message" && after.from === row.from);
  }
}

// Pending bubbles leave once the timeline holds a message with their text.
export function settlePending(
  pending: readonly PendingMessage[],
  entries: readonly ChatEntry[],
): PendingMessage[] {
  const sent = new Set(
    entries
      .filter((entry) => entry.item.type === "user_message")
      .map((entry) => String(entry.item.text ?? "").trim()),
  );
  return pending.filter((message) => !sent.has(message.text.trim()));
}

export function clockTime(iso: string) {
  const date = new Date(iso);
  const time = date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  const today = new Date();
  if (date.toDateString() === today.toDateString()) return `Hoy ${time}`;
  const yesterday = new Date(today.getTime() - 86_400_000);
  if (date.toDateString() === yesterday.toDateString()) return `Ayer ${time}`;
  return `${date.toLocaleDateString([], { day: "numeric", month: "short" })} ${time}`;
}

// Markdown left out of a one-line preview.
export function plainPreview(text: string) {
  return text
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/[*_`#>]+/g, "")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}
