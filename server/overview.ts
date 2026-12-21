import { isHarnessMessage } from "../shared/messages";
import type { Overview } from "../shared/rpc";
import { type Waiting, waitingOn } from "../shared/waiting";
import { startOfToday } from "./capitania";
import type { Crew, PaseoApi } from "./crew";
import { marineroApi, withTimeout } from "./stop";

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

function localDay(date: Date) {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

// Usage per day for the last `days` days, today included. Days without turns are listed too, so
// the chart keeps its gaps.
export async function usageHistory(crew: Crew, days: number) {
  const state = await crew.state();
  const first = new Date();
  first.setHours(0, 0, 0, 0);
  first.setDate(first.getDate() - (days - 1));
  const list = Array.from({ length: days }, (_, index) => {
    const day = new Date(first);
    day.setDate(first.getDate() + index);
    return localDay(day);
  });
  return { days: list, rows: state.usageByDay(first.toISOString()) };
}

// Archived Marineros listed after the live ones, newest first.
const ARCHIVED_SHOWN = 20;

export async function captainCrew(crew: Crew, paseo: PaseoApi, captainId: string) {
  const state = await crew.state();
  if (!state.captain(captainId)) throw new Error(`No existe el Capitán ${captainId}`);
  const all = state.marineros(captainId).toSorted((a, b) => b.createdAt.localeCompare(a.createdAt));
  const alive = all.filter((marinero) => !marinero.archivedAt);
  const archived = all.filter((marinero) => marinero.archivedAt).slice(0, ARCHIVED_SHOWN);
  const marineros = await Promise.all(
    alive.concat(archived).map(async (marinero) => {
      // A station Marinero is read through its station, with a deadline so one offline station
      // does not hold the whole panel.
      const refreshed = marinero.archivedAt
        ? null
        : await withTimeout(
            marineroApi(crew, paseo, marinero.serverId ?? null).then((api) =>
              api.agents.ref(marinero.agentId).refresh(),
            ),
          );
      const agent = refreshed?.agent;
      return Object.assign(marinero, {
        live: agent
          ? {
              status: agent.status,
              permissions: agent.pendingPermissions?.length ?? 0,
              model: agent.model ?? null,
              error: agent.lastError ?? null,
            }
          : null,
      });
    }),
  );
  return { marineros };
}

export async function overview(crew: Crew, paseo: PaseoApi): Promise<Overview> {
  const state = await crew.state();
  const settings = await crew.settings();
  const marineros = state.marineros();
  const captains = await Promise.all(
    state.captains().map(async (captain) => {
      let agentStatus: string | null = null;
      let waiting: Waiting | null = null;
      const last = captain.agentId ? await lastMessage(paseo, captain.agentId) : null;
      if (captain.agentId) {
        const refreshed = await paseo.agents
          .ref(captain.agentId)
          .refresh()
          .catch(() => null);
        agentStatus = refreshed?.agent.status ?? null;
        waiting = waitingOn(refreshed?.agent.pendingPermissions);
      }
      // The rows are fresh from the database, so they take the extra fields in place.
      return Object.assign(captain, {
        agentStatus,
        waitingOn: waiting,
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
