import { useRpc } from "@getpaseo/plugin/client";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useCallback, useEffect, useState } from "react";
import { searchFilesRpc } from "../shared/rpc";
import type { FileHit } from "./command-model";

// Paseo's file-mention search (hooks/use-agent-autocomplete.ts): typing waits 180 ms before it
// asks, the previous results stay while the next arrive, and the daemon sends its best matches.
const TYPING_MS = 180;
const STALE_MS = 15_000;

export interface FileSearch {
  hits: readonly FileHit[];
  /** Whether the hits belong to an older query, or none have come yet. */
  pending: boolean;
  failed: boolean;
  retry: () => void;
}

const NO_HITS: readonly FileHit[] = [];

// The files of the Capitán's folder that match `query`, asked for only while `wanted`.
export function useFileSearch(
  captainId: string,
  agentId: string | null,
  query: string,
  wanted: boolean,
): FileSearch {
  const search = useRpc(searchFilesRpc);
  const [typed, setTyped] = useState(query);
  useEffect(() => {
    const timer = setTimeout(() => setTyped(query), TYPING_MS);
    return () => clearTimeout(timer);
  }, [query]);
  const result = useQuery({
    queryKey: ["captains", "files", captainId, typed],
    enabled: wanted && agentId !== null,
    staleTime: STALE_MS,
    retry: false,
    refetchOnWindowFocus: false,
    placeholderData: keepPreviousData,
    queryFn: async () => (await search({ captainId, query: typed })).entries,
  });
  const { refetch } = result;
  const retry = useCallback(() => void refetch(), [refetch]);
  return {
    hits: result.data ?? NO_HITS,
    pending: typed !== query || result.isPending || result.isPlaceholderData,
    failed: result.isError,
    retry,
  };
}
