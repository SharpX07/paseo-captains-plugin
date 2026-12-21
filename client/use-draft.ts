import { useRpc } from "@getpaseo/plugin/client";
import { type SetStateAction, useCallback, useEffect, useRef, useState } from "react";
import { readDraftRpc, writeDraftRpc } from "../shared/rpc";
import { heldDraft, holdDraft, onQuote } from "./draft-store";

const SAVE_DELAY_MS = 500;

// The composer's text for one Capitán. It behaves like useState("") with three more guarantees:
// switching chats shows the text at once (the session map), reloading the app brings it back (the
// daemon keeps it, so it holds on every platform), and sending clears it. The save is debounced and
// runs on leaving the chat; a failed save keeps the local text, and the next change tries again.
export function useDraft(captainId: string) {
  const readRemote = useRpc(readDraftRpc);
  const writeRemote = useRpc(writeDraftRpc);
  const [text, setText] = useState(() => heldDraft(captainId) ?? "");
  const latest = useRef(text);
  const touched = useRef(heldDraft(captainId) !== undefined);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dirty = useRef(false);
  const save = useRef(writeRemote);
  save.current = writeRemote;

  const flush = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    if (!dirty.current) return;
    dirty.current = false;
    save.current({ captainId, text: latest.current }).catch(() => {
      dirty.current = true;
    });
  }, [captainId]);

  // The saved copy fills an empty composer once, unless Miguel has already typed or sent.
  useEffect(() => {
    if (touched.current) return;
    let alive = true;
    const load = async () => {
      const saved = await readRemote({ captainId }).catch(() => null);
      if (!alive || touched.current || !saved?.text) return;
      latest.current = saved.text;
      holdDraft(captainId, saved.text);
      setText(saved.text);
    };
    void load();
    return () => {
      alive = false;
    };
  }, [captainId, readRemote]);

  useEffect(() => flush, [flush]);

  const setDraft = useCallback(
    (next: SetStateAction<string>) => {
      const value = typeof next === "function" ? next(latest.current) : next;
      touched.current = true;
      latest.current = value;
      holdDraft(captainId, value);
      setText(value);
      dirty.current = true;
      if (timer.current) clearTimeout(timer.current);
      // Clearing is what sending does; it must not wait, or a reload could bring the text back.
      timer.current = setTimeout(flush, value === "" ? 0 : SAVE_DELAY_MS);
    },
    [captainId, flush],
  );
  useEffect(
    () =>
      onQuote(captainId, (quote) =>
        setDraft((current) => (current ? `${current}\n\n${quote}` : quote)),
      ),
    [captainId, setDraft],
  );
  return [text, setDraft] as const;
}
