import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { findMatches, findPosition } from "./find-model";

// Earlier pages read on their own while a query finds nothing, before waiting for ↑.
const AUTO_PAGES = 5;

interface Row {
  kind: string;
  key: string;
  text?: string;
}

// The find bar's state. The current match is held by row key, so pages prepended above don't move it.
export function useFind(
  rows: readonly Row[],
  loadOlder: () => Promise<boolean>,
  canLoadOlder: boolean,
) {
  const [open, setOpen] = useState(false);
  const [query, setQueryState] = useState("");
  const [currentKey, setCurrentKey] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const autoPages = useRef(0);

  const matches = useMemo(() => (open ? findMatches(rows, query) : []), [open, rows, query]);
  const found = currentKey ? matches.indexOf(currentKey) : -1;
  const index = found >= 0 ? found : matches.length - 1;
  const activeKey = index >= 0 ? (matches[index] ?? null) : null;

  const readBack = useCallback(() => {
    if (busy || !canLoadOlder) return;
    setBusy(true);
    loadOlder()
      .catch(() => false)
      .finally(() => setBusy(false));
  }, [busy, canLoadOlder, loadOlder]);

  const setQuery = useCallback((text: string) => {
    setQueryState(text);
    setCurrentKey(null);
    autoPages.current = 0;
  }, []);

  // A query that finds nothing reads back a few pages on its own.
  useEffect(() => {
    if (!open || !query.trim() || matches.length > 0 || busy || !canLoadOlder) return;
    if (autoPages.current >= AUTO_PAGES) return;
    autoPages.current += 1;
    readBack();
  }, [open, query, matches.length, busy, canLoadOlder, readBack]);

  const older = useCallback(() => {
    if (index > 0) {
      setCurrentKey(matches[index - 1] ?? null);
      return;
    }
    // At the oldest match, ↑ reads a page back; the next ↑ moves into it.
    readBack();
  }, [index, matches, readBack]);

  const newer = useCallback(() => {
    if (index >= 0 && index < matches.length - 1) setCurrentKey(matches[index + 1] ?? null);
  }, [index, matches]);

  const show = useCallback(() => setOpen(true), []);
  const close = useCallback(() => {
    setOpen(false);
    setQueryState("");
    setCurrentKey(null);
  }, []);

  return {
    open,
    query,
    setQuery,
    busy,
    activeKey,
    position: findPosition(index, matches.length, query),
    older,
    newer,
    show,
    close,
  };
}
