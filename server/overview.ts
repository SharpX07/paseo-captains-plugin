import type { Overview } from "../shared/rpc";
import { startOfToday } from "./capitania";
import type { Crew, PaseoApi } from "./crew";

export async function overview(crew: Crew, paseo: PaseoApi): Promise<Overview> {
  const state = await crew.state();
  const settings = await crew.settings();
  const marineros = state.marineros();
  const captains = await Promise.all(
    state.captains().map(async (captain) => {
      let agentStatus: string | null = null;
      if (captain.agentId) {
        const refreshed = await paseo.agents
          .ref(captain.agentId)
          .refresh()
          .catch(() => null);
        agentStatus = refreshed?.agent.status ?? null;
      }
      return {
        ...captain,
        agentStatus,
        marineros: marineros.filter((marinero) => marinero.captainId === captain.id).length,
      };
    }),
  );
  return {
    captains,
    tickets: state.tickets().map((ticket) => {
      const inspection = state.latestInspection(ticket.id);
      const verdict = inspection?.verdict as { resumen?: string } | null | undefined;
      return {
        ...ticket,
        inspection: inspection
          ? {
              round: inspection.round,
              status: inspection.status,
              summary: verdict?.resumen ?? null,
              reportPath: inspection.reportPath,
            }
          : null,
      };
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
