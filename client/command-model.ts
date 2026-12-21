// What the `/` and `@` menu offers. Replicates Paseo's slash-command autocomplete
// (packages/app/src/utils/agent-command-autocomplete.ts), minus Paseo's own client and plugin
// commands, which a Capitán chat does not have.
import { formatFileMention } from "./prompt-token";

export interface SlashCommand {
  name: string;
  description: string;
  argumentHint: string;
  kind?: string;
}

function score(name: string, query: string): number | null {
  const lower = name.toLowerCase();
  if (lower === query) return 0;
  if (lower.startsWith(query)) return 1;
  if (lower.split(/[-_:./\s]+/).some((word) => word.startsWith(query))) return 2;
  return lower.includes(query) ? 3 : null;
}

function unique(commands: readonly SlashCommand[]): SlashCommand[] {
  const seen = new Set<string>();
  return commands.filter((command) => {
    if (seen.has(command.name)) return false;
    seen.add(command.name);
    return true;
  });
}

/** The commands that match the query, best first; an empty query keeps the agent's order. */
export function rankCommands(commands: readonly SlashCommand[], query: string): SlashCommand[] {
  const wanted = query.trim().toLowerCase();
  const all = unique(commands);
  if (!wanted) return all;
  const scored: { command: SlashCommand; rank: number }[] = [];
  for (const command of all) {
    const rank = score(command.name, wanted);
    if (rank !== null) scored.push({ command, rank });
  }
  scored.sort((a, b) => a.rank - b.rank || a.command.name.localeCompare(b.command.name));
  return scored.map((entry) => entry.command);
}

/** Arrow keys wrap around, as Paseo's `getNextActiveIndex`. */
export function nextIndex(current: number, count: number, key: "ArrowUp" | "ArrowDown"): number {
  return key === "ArrowDown" ? (current + 1) % count : (current - 1 + count) % count;
}

/** A row of the menu, whatever it offers: what shows, and the token a pick writes. */
export interface MenuEntry {
  id: string;
  icon: "SquareSlash" | "Sparkles" | "File" | "Folder";
  label: string;
  hint?: string;
  description?: string;
  tag?: string;
  token: string;
}

/** A file or directory of the Capitán's folder, as the search lists it. */
export interface FileHit {
  path: string;
  kind: "file" | "directory";
}

/**
 * The commands a `/` offers. At the start of the message every command and skill; after
 * whitespace only skills, as Paseo's `filterInlineSkillCommandEntries`.
 */
export function commandEntries(
  commands: readonly SlashCommand[],
  query: string,
  atStart: boolean,
): MenuEntry[] {
  const offered = atStart ? commands : commands.filter((command) => command.kind === "skill");
  return rankCommands(offered, query).map((command) => ({
    id: `command:${command.name}`,
    icon: command.kind === "skill" ? "Sparkles" : "SquareSlash",
    label: `/${command.name}`,
    hint: command.argumentHint || undefined,
    description: command.description,
    tag: command.kind === "skill" ? "Skill" : undefined,
    token: `/${command.name}`,
  }));
}

export function fileEntries(hits: readonly FileHit[]): MenuEntry[] {
  return hits.map((hit) => ({
    id: `${hit.kind}:${hit.path}`,
    icon: hit.kind === "directory" ? "Folder" : "File",
    label: hit.path,
    token: formatFileMention(hit.path),
  }));
}
