import { usePaseo } from "@getpaseo/plugin/client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { buildChat, type ChatEntry, type PendingMessage, settlePending } from "./chat-model";

const TAIL = 200;
const POLL_MS = 8_000;
const REFETCH_DELAY_MS = 200;

interface Page {
  entries: ChatEntry[];
  running: boolean;
}

const TURN_START = new Set(["turn_started"]);
const TURN_END = new Set(["turn_completed", "turn_failed", "turn_canceled"]);

function streamEventType(event: unknown): string | null {
  const inner = (event as { event?: { type?: unknown } }).event;
  return typeof inner?.type === "string" ? inner.type : null;
}

// The Capitán's chat: the daemon's projected tail, refetched whenever its stream moves. The tail is
// authoritative, so the stream only says when to read it again.
export function useChat(agentId: string | null) {
  const paseo = usePaseo();
  const [page, setPage] = useState<Page | null>(null);
  const [pending, setPending] = useState<PendingMessage[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!agentId) return undefined;
    const ref = paseo.agents.ref(agentId);
    let alive = true;
    let loading = false;
    let again = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const load = async () => {
      if (loading) {
        again = true;
        return;
      }
      loading = true;
      try {
        const result = await ref.timeline.refetch({ direction: "tail", limit: TAIL });
        if (!alive) return;
        const entries = result.entries as unknown as ChatEntry[];
        const status = result.agent?.status ?? ref.status;
        setPage({ entries, running: status === "running" || status === "initializing" });
        setPending((current) => settlePending(current, entries));
        setError(null);
      } catch (caught) {
        if (alive) setError(caught instanceof Error ? caught.message : String(caught));
      } finally {
        loading = false;
        if (again && alive) {
          again = false;
          void load();
        }
      }
    };

    const onEvent = (event: unknown) => {
      const type = streamEventType(event);
      if (type && TURN_START.has(type))
        setPage((current) => current && { ...current, running: true });
      if (type && TURN_END.has(type))
        setPage((current) => current && { ...current, running: false });
      if (timer) return;
      timer = setTimeout(() => {
        timer = null;
        void load();
      }, REFETCH_DELAY_MS);
    };

    void load();
    const unsubscribe = ref.timeline.subscribe(onEvent);
    const poll = setInterval(() => void load(), POLL_MS);
    return () => {
      alive = false;
      unsubscribe();
      clearInterval(poll);
      if (timer) clearTimeout(timer);
    };
  }, [paseo, agentId]);

  const send = useCallback(
    async (text: string) => {
      if (!agentId) return;
      const message = { key: `p${Date.now()}`, text, at: new Date().toISOString() };
      setPending((current) => current.concat(message));
      try {
        await paseo.agents.ref(agentId).send(text, { activeTurnBehavior: "queue" });
      } catch (caught) {
        setPending((current) => current.filter((item) => item.key !== message.key));
        throw caught;
      }
    },
    [paseo, agentId],
  );

  const rows = useMemo(() => buildChat(page?.entries ?? [], pending), [page, pending]);
  return {
    rows,
    loaded: page !== null,
    running: page?.running ?? false,
    error,
    send,
  };
}
