import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { commandEntries, fileEntries, type MenuEntry, nextIndex } from "./command-model";
import { activeToken, insertPickedToken, type TokenTrigger } from "./prompt-token";
import { useCommands } from "./use-commands";
import { type FileSearch, useFileSearch } from "./use-file-search";

/** What the menu shows in place of rows. */
export type MenuStatus = "loading" | "empty" | "error";

export interface CommandMenu {
  open: boolean;
  /** What the open menu lists: commands after `/`, files after `@`. */
  trigger: TokenTrigger;
  /** The best match is last, against the composer, as in Paseo. */
  rows: readonly MenuEntry[];
  /** Matches past the row limit, left out until the query narrows. */
  hidden: number;
  selected: number;
  status: MenuStatus | null;
  pick: (entry: MenuEntry) => void;
  retry: () => void;
  onKey: (key: string, preventDefault: () => void) => boolean;
  onSelectionChange: (start: number) => void;
}

interface Input {
  captainId: string;
  agentId: string | null;
  text: string;
  setText: (text: string) => void;
  /** Called after a pick with where the caret belongs, so the input can take focus there. */
  onPicked: (caret: number) => void;
}

// A long list (a Claude agent has hundreds of skills) shows its best matches only.
const MAX_ROWS = 50;

// The `/` and `@` menu over the composer. Mirrors Paseo's useAgentAutocomplete and useAutocomplete
// (packages/app/src/hooks/): it opens on a `/` or `@` that starts a word, anywhere in the text,
// filters as the name is typed, Arrow keys move, Enter or Tab pick. A pick replaces only that token
// and sends nothing. Escape clears the message when a `/` command opens it, as Paseo does.
export function useCommandMenu({
  captainId,
  agentId,
  text,
  setText,
  onPicked,
}: Input): CommandMenu {
  // The cursor as the input last reported it, with the text length it was reported for. A report
  // for a text that has since changed is stale, and a message being typed has its cursor at the end.
  const [reported, setReported] = useState({ at: 0, length: 0 });
  const length = useRef(text.length);
  length.current = text.length;
  const cursor = reported.length === text.length ? reported.at : text.length;
  const active = useMemo(() => activeToken(text, cursor), [text, cursor]);
  const trigger = active?.trigger ?? "/";
  const query = active?.query ?? "";
  const slash = active?.trigger === "/";
  const mention = active?.trigger === "@";
  const atStart = active?.atStart ?? false;
  const commands = useCommands(agentId, slash);
  const files = useFileSearch(captainId, agentId, query, mention);

  const entries = useMemo(
    () => (mention ? fileEntries(files.hits) : commandEntries(commands.commands, query, atStart)),
    [mention, files.hits, commands.commands, query, atStart],
  );
  const count = Math.min(entries.length, MAX_ROWS);
  // Best match last. Built by index: Hermes has no `toReversed`.
  const rows = useMemo(
    () => Array.from({ length: count }, (_, row) => entries[count - 1 - row]),
    [entries, count],
  );
  const [choice, setChoice] = useState<{ index: number; query: string } | null>(null);
  useEffect(() => setChoice(null), [query, trigger]);
  const chosen = choice && choice.query === query && choice.index < rows.length ? choice.index : -1;
  const selected = chosen >= 0 ? chosen : rows.length - 1;

  const status = mention
    ? fileStatus(files, rows.length)
    : commandStatus(commands.state, commands.commands.length, rows.length);
  const open = active !== null && agentId !== null && (rows.length > 0 || status !== null);

  const pick = useCallback(
    (entry: MenuEntry) => {
      if (!active) return;
      const next = insertPickedToken(text, active, entry.token);
      setReported({ at: next.caret, length: next.text.length });
      setText(next.text);
      onPicked(next.caret);
    },
    [active, text, setText, onPicked],
  );

  const onKey = useCallback(
    (key: string, preventDefault: () => void) => {
      if (!open) return false;
      if (key === "Escape") {
        if (!slash || !atStart) return false;
        preventDefault();
        setText("");
        return true;
      }
      if (rows.length === 0) return false;
      if (key === "ArrowUp" || key === "ArrowDown") {
        preventDefault();
        setChoice({ index: nextIndex(selected, rows.length, key), query });
        return true;
      }
      if (key === "Tab" || key === "Enter") {
        preventDefault();
        pick(rows[selected]);
        return true;
      }
      return false;
    },
    [open, slash, atStart, rows, selected, query, pick, setText],
  );

  const onSelectionChange = useCallback(
    (start: number) => setReported({ at: start, length: length.current }),
    [],
  );
  const retry = mention ? files.retry : commands.retry;
  return {
    open,
    trigger,
    rows,
    hidden: entries.length - count,
    selected,
    status,
    pick,
    retry,
    onKey,
    onSelectionChange,
  };
}

function commandStatus(
  state: "loading" | "ready" | "error",
  total: number,
  shown: number,
): MenuStatus | null {
  if (state === "error") return "error";
  if (state === "loading") return "loading";
  if (state === "ready" && total > 0 && shown === 0) return "empty";
  return null;
}

// A search always answers: with nothing it says so, once the answer is for what is typed.
function fileStatus(files: FileSearch, shown: number): MenuStatus | null {
  if (shown > 0) return null;
  if (files.pending) return "loading";
  return files.failed ? "error" : "empty";
}
