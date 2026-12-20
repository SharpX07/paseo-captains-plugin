import type { Overview } from "../shared/rpc";
import type { Crew, PaseoApi } from "./crew";

function startOfToday(): string {
  const day = new Date();
  day.setHours(0, 0, 0, 0);
  return day.toISOString();
}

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
    tickets: state.tickets(),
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
