// The token under the cursor in the composer: a `/command` or an `@file` being typed. One function
// finds both. Replicates Paseo's findActiveSlashCommand and findActiveFileMention
// (packages/app/src/utils/agent-command-autocomplete.ts, file-mention-autocomplete.ts) and
// composer/prompt-tokens.ts, which hold the file-mention format.

export type TokenTrigger = "/" | "@";

/** The `/query` or `@query` being typed, from its trigger to the cursor. */
export interface ActiveToken {
  trigger: TokenTrigger;
  start: number;
  end: number;
  query: string;
  /** Whether the token opens the message, where commands (not only skills) are offered. */
  atStart: boolean;
}

const WHITESPACE = /\s/;
const WORD_BEFORE_MENTION = /[\w+]/;
const INVALID_QUERY: Record<TokenTrigger, RegExp> = {
  "/": /[/\s"']/,
  "@": /[\s"'<>]/,
};

// A `/` follows whitespace or the start; an `@` follows anything but a word character, so an
// email address is not a mention. The same rule as the file token a picked file becomes.
function canStart(trigger: TokenTrigger, text: string, index: number): boolean {
  if (index === 0) return true;
  const before = text[index - 1];
  return trigger === "/" ? WHITESPACE.test(before) : !WORD_BEFORE_MENTION.test(before);
}

function find(trigger: TokenTrigger, text: string, cursor: number): ActiveToken | null {
  const head = text.slice(0, cursor);
  for (
    let at = head.lastIndexOf(trigger);
    at >= 0;
    at = at === 0 ? -1 : head.lastIndexOf(trigger, at - 1)
  ) {
    const query = head.slice(at + 1);
    if (!canStart(trigger, text, at) || INVALID_QUERY[trigger].test(query)) continue;
    return { trigger, start: at, end: cursor, query, atStart: at === 0 };
  }
  return null;
}

/** The token being typed at `cursor`, or null. A file mention wins over a command, as in Paseo. */
export function activeToken(text: string, cursor: number): ActiveToken | null {
  const at = Math.max(0, Math.min(cursor, text.length));
  return find("@", text, at) ?? find("/", text, at);
}

/** The text that mentions a file: `@"relative/path"`, with `\` and `"` escaped. */
export function formatFileMention(relativePath: string): string {
  return `@"${relativePath.replace(/[\\"]/g, "\\$&")}"`;
}

/**
 * The text after picking: `token` in place of what was typed, with one space after it. A space or
 * tab already after it serves instead. Returns where the caret lands, as Paseo's `insertPickedToken`.
 */
export function insertPickedToken(
  text: string,
  active: ActiveToken,
  token: string,
): { text: string; caret: number } {
  const after = text.slice(active.end);
  const space = /^[^\S\r\n]/.test(after) ? "" : " ";
  const before = text.slice(0, active.start);
  return {
    text: `${before}${token}${space}${after}`,
    caret: before.length + token.length + 1,
  };
}
