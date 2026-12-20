import { isHarnessMessage } from "../shared/messages";
import type { Overview } from "../shared/rpc";
import { startOfToday } from "./capitania";
import type { Crew, PaseoApi } from "./crew";

async function lastMessage(paseo: PaseoApi, agentId: string) {
  const page = await paseo.agents
    .ref(agentId)
    .timeline.refetch({ direction: "tail", limit: 12 })
    .catch(() => null);
  for (const entry of (page?.entries ?? []).toReversed()) {
    const item = entry.item;
    if (item.type === "assistant_message" && item.text.trim()) {
      return { text: item.text.slice(0, 280), at: entry.timestamp, from: "captain" as const };
    }
    if (item.type === "user_message") {
      const from = isHarnessMessage(item.text) ? ("harness" as const) : ("miguel" as const);
      return { text: item.text.slice(0, 280), at: entry.timestamp, from };
    }
  }
  return null;
}

export async function overview(crew: Crew, paseo: PaseoApi): Promise<Overview> {
  const state = await crew.state();
  const settings = await crew.settings();
  const marineros = state.marineros();
  const captains = await Promise.all(
    state.captains().map(async (captain) => {
      let agentStatus: string | null = null;
      const last = captain.agentId ? await lastMessage(paseo, captain.agentId) : null;
      if (captain.agentId) {
        const refreshed = await paseo.agents
          .ref(captain.agentId)
          .refresh()
          .catch(() => null);
        agentStatus = refreshed?.agent.status ?? null;
      }
      // The rows are fresh from the database, so they take the extra fields in place.
      return Object.assign(captain, {
        agentStatus,
        lastMessage: last,
        marineros: marineros.filter(
          (marinero) => marinero.captainId === captain.id && !marinero.archivedAt,
        ).length,
      });
    }),
  );
  return {
    captains,
    tickets: state.tickets().map((ticket) => {
      const inspection = state.latestInspection(ticket.id);
      const verdict = inspection?.verdict as { resumen?: string } | null | undefined;
      return Object.assign(ticket, {
        inspection: inspection
          ? {
              round: inspection.round,
              status: inspection.status,
              summary: verdict?.resumen ?? null,
              reportPath: inspection.reportPath,
            }
          : null,
      });
    }),
    asks: state.asks(),
    marineros,
    usageToday: state.usageSince(startOfToday()),
    budget: {
      mode: settings.budget.mode,
      perCaptainPerDay: settings.budget.perCaptainPerDay,
      perDay: settings.budget.perDay,
    },
  };
}
