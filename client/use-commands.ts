import { usePaseo } from "@getpaseo/plugin/client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";
import type { SlashCommand } from "./command-model";

// Paseo's cache policy for an agent's commands (packages/app/src/agent-commands/cache/index.ts).
const STALE_MS = 600_000;
const KEPT_MS = 1_800_000;
const RETRIES = 3;

const commandsKey = (agentId: string | null) => ["captains", "commands", agentId] as const;

export interface Commands {
  commands: readonly SlashCommand[];
  state: "loading" | "ready" | "error";
  retry: () => void;
}

// The slash commands and skills the Capitán's session loaded, asked for only while `wanted`.
export function useCommands(agentId: string | null, wanted: boolean): Commands {
  const paseo = usePaseo();
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: commandsKey(agentId),
    enabled: wanted && agentId !== null,
    staleTime: STALE_MS,
    gcTime: KEPT_MS,
    retry: RETRIES,
    retryDelay: (attempt) => Math.min(1000 * 2 ** attempt, 5000),
    refetchOnWindowFocus: false,
    queryFn: async (): Promise<SlashCommand[]> => {
      if (!agentId) return [];
      const result = await paseo.agents.ref(agentId).commands();
      if (result.error) throw new Error(result.error);
      return result.commands;
    },
  });
  // Reset rather than refetch: a refetch keeps the error status while it runs.
  const retry = useCallback(() => {
    void queryClient.resetQueries({ queryKey: commandsKey(agentId), exact: true });
  }, [queryClient, agentId]);
  const pending = query.data === undefined;
  return {
    commands: query.data ?? NO_COMMANDS,
    state: stateOf(pending, query.isError),
    retry,
  };
}

const NO_COMMANDS: readonly SlashCommand[] = [];

function stateOf(pending: boolean, failed: boolean): Commands["state"] {
  if (!pending) return "ready";
  return failed ? "error" : "loading";
}
