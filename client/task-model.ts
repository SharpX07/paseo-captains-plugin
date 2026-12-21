import type { ChatEntry } from "./chat-model";

export type TaskState = "pending" | "running" | "done";

export interface TaskRow {
  key: string;
  text: string;
  state: TaskState;
}

// The agent's TodoWrite list as the timeline carries it: a `todo` item whose `items` are
// { text, completed, id?, status?, activeForm? }. Same reading as Paseo's task list row.
function toRow(raw: unknown, index: number): TaskRow | null {
  if (!raw || typeof raw !== "object") return null;
  const task = raw as Record<string, unknown>;
  const text = typeof task.text === "string" ? task.text : "";
  if (!text) return null;
  const done = task.completed === true || task.status === "completed";
  const running = !done && task.status === "in_progress";
  const active = typeof task.activeForm === "string" ? task.activeForm : "";
  let state: TaskState = "pending";
  if (done) state = "done";
  else if (running) state = "running";
  return {
    key: typeof task.id === "string" ? task.id : `${index}:${text}`,
    text: running && active ? active : text,
    state,
  };
}

// The current list is the newest `todo` item: each TodoWrite replaces the whole list.
export function latestTasks(entries: readonly ChatEntry[]): TaskRow[] {
  for (let at = entries.length - 1; at >= 0; at -= 1) {
    const item = entries[at].item;
    if (item.type !== "todo" || !Array.isArray(item.items)) continue;
    const rows: TaskRow[] = [];
    item.items.forEach((raw, index) => {
      const row = toRow(raw, index);
      if (row) rows.push(row);
    });
    return rows;
  }
  return [];
}

export function tasksDone(tasks: readonly TaskRow[]) {
  return tasks.filter((task) => task.state === "done").length;
}
