import { usePaseo } from "@getpaseo/plugin/client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { buildChat, type ChatEntry, type PendingMessage, settlePending } from "./chat-model";
import type { SendBehavior } from "./send-behavior";

const TAIL = 200;
const NO_PERMISSIONS: ChatPermission[] = [];
const POLL_MS = 8_000;
const REFETCH_DELAY_MS = 200;

export interface SentImage {
  data: string;
  mimeType: string;
}

export interface ChatPermission {
  id: string;
  name: string;
  title?: string;
  description?: string;
}

interface Page {
  entries: ChatEntry[];
  running: boolean;
  permissions: ChatPermission[];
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
        const permissions = (result.agent?.pendingPermissions ?? []).map((request) => ({
          id: request.id,
          name: request.name,
          title: request.title,
          description: request.description,
        }));
        setPage({
          entries,
          running: status === "running" || status === "initializing",
          permissions,
        });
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
    async (text: string, behavior: SendBehavior = "queue", images?: SentImage[]) => {
      if (!agentId) return;
      const message = { key: `p${Date.now()}`, text, at: new Date().toISOString() };
      setPending((current) => current.concat(message));
      try {
        await paseo.agents.ref(agentId).send(text, {
          activeTurnBehavior: behavior,
          ...(images?.length ? { images } : {}),
        });
      } catch (caught) {
        setPending((current) => current.filter((item) => item.key !== message.key));
        throw caught;
      }
    },
    [paseo, agentId],
  );

  const respond = useCallback(
    async (requestId: string, allow: boolean) => {
      if (!agentId) return;
      await paseo.agents.ref(agentId).respondToPermission({
        requestId,
        response: allow ? { behavior: "allow" } : { behavior: "deny" },
      });
      setPage(
        (current) =>
          current && {
            ...current,
            permissions: current.permissions.filter((item) => item.id !== requestId),
          },
      );
    },
    [paseo, agentId],
  );

  const rows = useMemo(() => buildChat(page?.entries ?? [], pending), [page, pending]);
  // When the Capitán last wrote, for the sidebar's unread dot.
  const lastCaptainAt = useMemo(() => {
    const entries = page?.entries ?? [];
    for (const entry of entries.toReversed()) {
      const text = entry.item.text;
      if (entry.item.type === "assistant_message" && typeof text === "string" && text.trim()) {
        return entry.timestamp;
      }
    }
    return null;
  }, [page]);
  return {
    rows,
    lastCaptainAt,
    loaded: page !== null,
    running: page?.running ?? false,
    error,
    send,
    respond,
    permissions: page?.permissions ?? NO_PERMISSIONS,
  };
}
