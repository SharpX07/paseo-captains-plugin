import { useRpc } from "@getpaseo/plugin/client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { type AskView, markCaptainReadRpc, type Overview, overviewRpc } from "../shared/rpc";

export const OVERVIEW_KEY = ["captains", "overview"] as const;

export type CaptainOverview = Overview["captains"][number];

// One cache for the sidebar and every screen, so they agree on what they show.
export function useOverview() {
  const fetchOverview = useRpc(overviewRpc);
  return useQuery({
    queryKey: OVERVIEW_KEY,
    queryFn: () => fetchOverview({}),
    refetchInterval: 10_000,
  });
}

export function errorText(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

export function pendingAsks(asks: readonly AskView[], captainId?: string) {
  return asks.filter(
    (ask) => ask.status === "pendiente" && (captainId === undefined || ask.captainId === captainId),
  );
}

// The Capitán wrote last and Miguel has not opened its chat since.
export function isUnread(captain: CaptainOverview) {
  const last = captain.lastMessage;
  if (!last || last.from !== "captain") return false;
  return !captain.readAt || Date.parse(last.at) > Date.parse(captain.readAt);
}

// Marks the Capitán's chat read up to its newest message while the chat is open.
export function useMarkRead(captain: CaptainOverview, lastCaptainAt: string | null) {
  const markRead = useRpc(markCaptainReadRpc);
  const queryClient = useQueryClient();
  const sent = useRef<string | null>(null);
  const { id, readAt } = captain;
  useEffect(() => {
    if (!lastCaptainAt || sent.current === lastCaptainAt) return;
    if (readAt && Date.parse(lastCaptainAt) <= Date.parse(readAt)) return;
    sent.current = lastCaptainAt;
    markRead({ id, at: lastCaptainAt })
      .then(() => queryClient.invalidateQueries({ queryKey: OVERVIEW_KEY }))
      .catch(() => {
        sent.current = null;
      });
  }, [id, readAt, lastCaptainAt, markRead, queryClient]);
}

export const CLOSED_TICKET_STATUSES = new Set(["hecho", "descartado"]);

// The Capitán's name without the "capitan-" every id starts with.
export function shortName(captainId: string) {
  return captainId.replace(/^capit[aá]n-/, "");
}

export function relativeTime(iso: string | null | undefined) {
  if (!iso) return null;
  const minutes = Math.round((Date.now() - new Date(iso).getTime()) / 60_000);
  if (minutes < 1) return "ahora";
  if (minutes < 60) return `hace ${minutes} min`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `hace ${hours} h`;
  return `hace ${Math.round(hours / 24)} d`;
}
