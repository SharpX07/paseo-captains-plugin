import { cardIdOf } from "../shared/cards";
import { splitHarnessMessage } from "../shared/messages";

// The slice of a timeline entry the chat reads. Kept structural so it matches the client's types.
export interface ChatEntry {
  item: { type: string; [key: string]: unknown };
  timestamp: string;
  seqStart: number;
  seqEnd?: number;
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
  // A Marinero the Capitán launched, failed to launch, or that finished a turn.
  | {
      kind: "crew";
      key: string;
      action: "launching" | "launched" | "failed" | "assigned" | "finished";
      // Empty when the timeline does not name the Marinero; the screen looks it up by agentId.
      title: string;
      agentId: string | null;
      detail: string | null;
      at: string;
    }
  // A card the Capitán showed with show_card; the screen reads it from the daemon by id.
  | { kind: "card"; key: string; cardId: string; at: string }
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

const LAUNCH_TOOLS = new Set(["create_agent", "marinero_estacion"]);
const SEND_TOOLS = new Set(["send_agent_prompt", "marinero_estacion_enviar"]);

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" ? (value as Record<string, unknown>) : {};
}

// The refusal text inside a failed tool result, which arrives as JSON with an `error` field.
function failureText(error: unknown) {
  const content = record(error).content;
  if (typeof content !== "string") return null;
  try {
    const parsed = record(JSON.parse(content));
    return typeof parsed.error === "string" ? parsed.error : content;
  } catch {
    return content;
  }
}

function launchRow(entry: ChatEntry, key: string): ChatRow {
  const { item } = entry;
  const detail = record(item.detail);
  const input = record(detail.input);
  const output = record(record(detail.output).output);
  const title = typeof input.title === "string" ? input.title : "Marinero";
  const agentId = typeof output.agentId === "string" ? output.agentId : null;
  let action: "launching" | "launched" | "failed" = "launched";
  if (item.status === "running") action = "launching";
  else if (item.status === "failed" || !agentId) action = "failed";
  return {
    kind: "crew",
    key,
    action,
    title,
    agentId,
    detail: action === "failed" ? failureText(item.error) : null,
    at: entry.timestamp,
  };
}

// The Capitán gave more work to a Marinero it already had.
function assignedRow(entry: ChatEntry, key: string): ChatRow {
  const { item } = entry;
  const input = record(record(item.detail).input);
  const prompt = typeof input.prompt === "string" ? input.prompt : (input.text ?? "");
  const id = input.agentId ?? input.agent_id;
  const agentId = typeof id === "string" ? id : null;
  const failed = item.status === "failed";
  return {
    kind: "crew",
    key,
    action: failed ? "failed" : "assigned",
    title: "",
    agentId,
    detail: failed ? failureText(item.error) : plainPreview(String(prompt)).slice(0, 400),
    at: entry.timestamp,
  };
}

// Paseo's note that a subscribed agent settled: "Agent <id> (<title>) finished." then its answer.
function finishedRow(entry: ChatEntry, key: string): ChatRow {
  const detail = record(entry.item.detail);
  const text = typeof detail.text === "string" ? detail.text : "";
  const agentId = /Agent ([0-9a-f-]{36})/.exec(text)?.[1] ?? null;
  const answer = /<agent-response>\s*([\s\S]*?)(?:<\/agent-response>|$)/.exec(text)?.[1] ?? null;
  return {
    kind: "crew",
    key,
    action: "finished",
    title: typeof detail.label === "string" ? detail.label : "Marinero",
    agentId,
    detail: answer ? plainPreview(answer).slice(0, 400) : null,
    at: entry.timestamp,
  };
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
      if (LAUNCH_TOOLS.has(toolName(item))) return launchRow(entry, key);
      if (SEND_TOOLS.has(toolName(item))) return assignedRow(entry, key);
      if (item.name === "agent_finished") return finishedRow(entry, key);
      if (toolName(item) === "show_card" && item.status === "completed") {
        const cardId = cardIdOf(record(item.detail).output ?? item.detail);
        if (cardId) return { kind: "card", key, cardId, at: entry.timestamp };
      }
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
    if (
      row.kind === "message" ||
      row.kind === "event" ||
      row.kind === "crew" ||
      row.kind === "card"
    ) {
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
