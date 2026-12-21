import { usePaseo } from "@getpaseo/plugin/client";
import type { PaseoAgentQueueItem } from "@getpaseo/client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { presentQueue, type QueueView } from "./queue-model";

const NO_ITEMS: PaseoAgentQueueItem[] = [];

export interface QueueControls {
  view: QueueView;
  /** The queue could not be read; the tray offers a retry. */
  failed: boolean;
  retry: () => void;
  /** Takes the message out of the queue and returns its text, or null when the host was faster. */
  withdraw: (messageId: string) => Promise<string | null>;
  /** Sends the message now, steering the running turn. */
  promote: (messageId: string) => Promise<boolean>;
}

// The messages the daemon holds for the Capitán, live. The daemon owns the queue and pushes its
// state, so there is no polling: a withdraw or a promote only changes what the next push says.
// Mirrors Paseo's useAgentQueue (packages/app/src/composer/queue/track.tsx).
export function useQueue(agentId: string | null): QueueControls {
  const paseo = usePaseo();
  const [state, setState] = useState<{ items: PaseoAgentQueueItem[]; held: boolean }>({
    items: NO_ITEMS,
    held: false,
  });
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState<ReadonlySet<string>>(() => new Set());
  const [attempt, setAttempt] = useState(0);
  // The agent this hook serves right now. A withdraw or promote that settles after the chat
  // unmounted or moved to another Capitán must not touch the new state.
  const current = useRef(agentId);

  useEffect(() => {
    current.current = agentId;
    setState({ items: NO_ITEMS, held: false });
    setFailed(false);
    setBusy(new Set());
    if (!agentId) return undefined;
    const unsubscribe = paseo.agents.ref(agentId).queue.subscribe(
      (next) => {
        setFailed(false);
        setState({ items: next.items, held: next.held });
      },
      { onError: () => setFailed(true) },
    );
    return () => {
      current.current = null;
      unsubscribe();
    };
  }, [paseo, agentId, attempt]);

  const retry = useCallback(() => setAttempt((count) => count + 1), []);

  const markBusy = useCallback((forAgent: string, messageId: string, on: boolean) => {
    if (current.current !== forAgent) return;
    setBusy((held) => {
      const next = new Set(held);
      if (on) next.add(messageId);
      else next.delete(messageId);
      return next;
    });
  }, []);

  const withdraw = useCallback(
    async (messageId: string) => {
      if (!agentId) return null;
      markBusy(agentId, messageId, true);
      try {
        const result = await paseo.agents.ref(agentId).queue.withdraw(messageId);
        return result.withdrawn ? result.item.text : null;
      } finally {
        markBusy(agentId, messageId, false);
      }
    },
    [paseo, agentId, markBusy],
  );

  const promote = useCallback(
    async (messageId: string) => {
      if (!agentId) return false;
      markBusy(agentId, messageId, true);
      try {
        const result = await paseo.agents.ref(agentId).queue.promote(messageId, "steer");
        return result.promoted;
      } finally {
        markBusy(agentId, messageId, false);
      }
    },
    [paseo, agentId, markBusy],
  );

  const view = useMemo(() => presentQueue(state.items, state.held, busy), [state, busy]);
  return { view, failed, retry, withdraw, promote };
}
