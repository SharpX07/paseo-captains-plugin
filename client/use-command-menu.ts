import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  activeSlash,
  nextIndex,
  pickedText,
  rankCommands,
  type SlashCommand,
} from "./command-model";
import { useCommands } from "./use-commands";

/** What the menu shows in place of rows. */
export type MenuStatus = "loading" | "empty" | "error";

export interface CommandMenu {
  open: boolean;
  /** The best match is last, against the composer, as in Paseo. */
  rows: readonly SlashCommand[];
  /** Matches past the row limit, left out until the query narrows. */
  hidden: number;
  selected: number;
  status: MenuStatus | null;
  pick: (command: SlashCommand) => void;
  retry: () => void;
  onKey: (key: string, preventDefault: () => void) => boolean;
  onSelectionChange: (start: number) => void;
}

interface Input {
  agentId: string | null;
  text: string;
  setText: (text: string) => void;
  onPicked: () => void;
}

// A long list (a Claude agent has hundreds of skills) shows its best matches only.
const MAX_ROWS = 50;

// The `/` menu over the composer. Mirrors Paseo's useAgentAutocomplete and useAutocomplete
// (packages/app/src/hooks/): it opens on a leading `/`, filters as the name is typed, Arrow keys
// move, Enter or Tab pick, Escape clears the message. A pick writes `/name ` and sends nothing.
export function useCommandMenu({ agentId, text, setText, onPicked }: Input): CommandMenu {
  // The cursor as the input last reported it, with the text length it was reported for. A report
  // for a text that has since changed is stale, and a message being typed has its cursor at the end.
  const [reported, setReported] = useState({ at: 0, length: 0 });
  const length = useRef(text.length);
  length.current = text.length;
  const cursor = reported.length === text.length ? reported.at : text.length;
  const active = useMemo(() => activeSlash(text, cursor), [text, cursor]);
  const query = active?.query ?? "";
  const { commands, state, retry } = useCommands(agentId, active !== null);

  const ranked = useMemo(() => rankCommands(commands, query), [commands, query]);
  const count = Math.min(ranked.length, MAX_ROWS);
  // Best match last. Built by index: Hermes has no `toReversed`.
  const rows = useMemo(
    () => Array.from({ length: count }, (_, row) => ranked[count - 1 - row]),
    [ranked, count],
  );
  const [choice, setChoice] = useState<{ index: number; query: string } | null>(null);
  useEffect(() => setChoice(null), [query]);
  const chosen = choice && choice.query === query && choice.index < rows.length ? choice.index : -1;
  const selected = chosen >= 0 ? chosen : rows.length - 1;

  const status = statusOf(state, commands.length, rows.length);
  const open = active !== null && agentId !== null && (rows.length > 0 || status !== null);

  const pick = useCallback(
    (command: SlashCommand) => {
      if (!active) return;
      const next = pickedText(text, active, command.name);
      setReported({ at: next.length, length: next.length });
      setText(next);
      onPicked();
    },
    [active, text, setText, onPicked],
  );

  const onKey = useCallback(
    (key: string, preventDefault: () => void) => {
      if (!open) return false;
      if (key === "Escape") {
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
    [open, rows, selected, query, pick, setText],
  );

  const onSelectionChange = useCallback(
    (start: number) => setReported({ at: start, length: length.current }),
    [],
  );
  return {
    open,
    rows,
    hidden: ranked.length - count,
    selected,
    status,
    pick,
    retry,
    onKey,
    onSelectionChange,
  };
}

function statusOf(
  state: "loading" | "ready" | "error",
  total: number,
  shown: number,
): MenuStatus | null {
  if (state === "error") return "error";
  if (state === "loading") return "loading";
  if (state === "ready" && total > 0 && shown === 0) return "empty";
  return null;
}
