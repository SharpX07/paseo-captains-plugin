import { useRpc } from "@getpaseo/plugin/client";
import { useQuery } from "@tanstack/react-query";
import { type AskView, type Overview, overviewRpc } from "../shared/rpc";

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
