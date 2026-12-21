// What the `/` menu offers and what a pick writes. Replicates Paseo's slash-command autocomplete
// (packages/app/src/utils/agent-command-autocomplete.ts, composer/prompt-tokens.ts), minus Paseo's
// own client and plugin commands, which a Capitán chat does not have.

export interface SlashCommand {
  name: string;
  description: string;
  argumentHint: string;
  kind?: string;
}

/** The `/query` the message starts with while the cursor is still inside it. */
export interface ActiveSlash {
  query: string;
  end: number;
}

const WHITESPACE = /\s/;
const INVALID_QUERY_CHARS = /[/"']/;

/**
 * The command being typed, or null. Only a leading `/` counts: the menu does not open for a `/`
 * in the middle of a message. The cursor must not be past the first word, so typing a space
 * after the name (or an argument) closes it.
 */
export function activeSlash(text: string, cursor: number): ActiveSlash | null {
  if (!text.startsWith("/")) return null;
  let end = 1;
  while (end < text.length && !WHITESPACE.test(text[end])) end += 1;
  const query = text.slice(1, end);
  if (INVALID_QUERY_CHARS.test(query)) return null;
  return cursor > end ? null : { query, end };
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

/** The text after picking: `/name ` in place of what was typed, as Paseo's `insertPickedToken`. */
export function pickedText(text: string, active: ActiveSlash, name: string): string {
  const after = text.slice(active.end);
  const space = /^[^\S\r\n]/.test(after) ? "" : " ";
  return `/${name}${space}${after}`;
}
