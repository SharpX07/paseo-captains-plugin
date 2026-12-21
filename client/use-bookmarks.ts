import { useSettings } from "@getpaseo/plugin/client";
import { useToast } from "@getpaseo/plugin/client/ui";
import { useCallback, useMemo, useRef } from "react";
import {
  type Bookmark,
  bookmarkKey,
  bookmarkSettings,
  excerptOf,
  quoteMessage,
  setBookmark,
} from "../shared/bookmarks";
import { sendQuote } from "./draft-store";
import type { MessageActions, RowMessage } from "./message-copy";
import { errorText } from "./overview";

const NONE: readonly Bookmark[] = [];

/** The saved messages of every Capitán, and the save and quote actions of one Capitán's chat. */
export function useBookmarks(captainId: string) {
  const settings = useSettings(bookmarkSettings);
  const toast = useToast();
  const latest = useRef(settings);
  latest.current = settings;
  const entries = settings.status === "ready" ? settings.values.entries : NONE;
  const keys = useMemo(() => new Set(entries.map(bookmarkKey)), [entries]);

  const change = useCallback(
    async (bookmark: Bookmark, saved: boolean) => {
      const current = latest.current;
      if (current.status !== "ready") return;
      try {
        const next = setBookmark(current.values.entries, bookmark, saved);
        if (await current.save({ entries: next }, current.revision)) return;
        // Another device saved first: read its list; the press can be repeated.
        await current.reload();
        toast.error("Los guardados cambiaron en otro dispositivo. Vuelve a intentarlo.");
      } catch (error) {
        toast.error(errorText(error));
      }
    },
    [toast],
  );

  const actions = useMemo<Omit<MessageActions, "voice">>(() => {
    const keyOf = (message: RowMessage) => bookmarkKey({ captainId, ...message });
    return {
      isSaved: (message) => keys.has(keyOf(message)),
      toggleSaved: (message) => {
        const bookmark: Bookmark = {
          captainId,
          rowKey: message.rowKey,
          at: message.at,
          from: message.from,
          excerpt: excerptOf(message.text),
          savedAt: new Date().toISOString(),
        };
        void change(bookmark, !keys.has(keyOf(message)));
      },
      quote: (message) => sendQuote(captainId, quoteMessage(message.text, message.from)),
    };
  }, [captainId, keys, change]);

  const remove = useCallback((bookmark: Bookmark) => void change(bookmark, false), [change]);
  return { entries, ready: settings.status === "ready", actions, remove };
}
