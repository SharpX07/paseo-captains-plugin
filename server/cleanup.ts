import { existsSync } from "node:fs";
import { readdir, rm, stat } from "node:fs/promises";
import path from "node:path";
import type { Crew, PaseoApi } from "./crew";
import type { Ticket } from "./state";

const DAY_MS = 24 * 60 * 60_000;

// What happens when a ticket closes. Its Marineros are archived: a closed ticket needs no crew.
// A merged ticket also gives back the worktrees its Marineros used, unless some other live agent
// still works in one. A discarded ticket keeps its worktrees, in case Miguel wants to look.
export async function closeTicket(crew: Crew, paseo: PaseoApi, ticket: Ticket) {
  const state = await crew.state();
  const marineros = state
    .marineros(ticket.captainId ?? undefined)
    // A Marinero still working was handed other work: it stays.
    .filter(
      (marinero) =>
        marinero.ticketId === ticket.id && !marinero.archivedAt && marinero.status !== "trabajando",
    );
  // Workspaces by host: "" is this daemon, otherwise an estación's serverId.
  const workspaces = new Map<string, Set<string>>();
  for (const marinero of marineros) {
    const host = marinero.serverId ?? "";
    const api = await apiFor(crew, paseo, host);
    if (!api) continue;
    const ref = api.agents.ref(marinero.agentId);
    await ref.refresh().catch(() => null);
    if (ref.workspaceId) {
      const set = workspaces.get(host) ?? new Set<string>();
      set.add(ref.workspaceId);
      workspaces.set(host, set);
    }
    await ref
      .archive()
      .then(({ archivedAt }) => state.archiveMarinero(marinero.agentId, archivedAt))
      .catch((error: unknown) =>
        console.error(`[captains] archive of ${marinero.agentId} failed`, error),
      );
  }
  // Nothing is left to decide on a closed ticket: its pending asks leave Miguel's Buzón.
  for (const ask of state.asks("pendiente").filter((item) => item.ticketId === ticket.id)) {
    state.closeAsk(ask.id, "retirada", `ticket ${ticket.status}`);
  }
  if (ticket.status === "hecho") {
    for (const [host, ids] of workspaces) {
      const api = await apiFor(crew, paseo, host);
      if (!api) continue;
      for (const workspaceId of ids) await releaseWorktree(crew, api, host, workspaceId);
    }
  }
  await notifyDependents(crew, paseo, ticket);
}

// An estación that is offline keeps its Marineros until the next close; nothing here retries.
async function apiFor(crew: Crew, paseo: PaseoApi, host: string): Promise<PaseoApi | null> {
  if (!host) return paseo;
  return crew.stations.api(paseo, host).catch((error: unknown) => {
    console.error(`[captains] estación ${host} no disponible al cerrar`, error);
    return null;
  });
}

async function releaseWorktree(crew: Crew, api: PaseoApi, host: string, workspaceId: string) {
  const ref = api.workspaces.ref(workspaceId);
  await ref.refresh().catch(() => null);
  // Only worktrees: never the checkout a Capitán works from.
  if (ref.current()?.workspaceKind !== "worktree") return;
  // Marineros of other tickets may share a feature's worktree.
  const state = await crew.state();
  for (const marinero of state.marineros().filter((item) => !item.archivedAt)) {
    if ((marinero.serverId ?? "") !== host) continue;
    const agent = api.agents.ref(marinero.agentId);
    await agent.refresh().catch(() => null);
    if (agent.workspaceId === workspaceId) return;
  }
  await api.workspaces
    .archive(workspaceId)
    .catch((error: unknown) => console.error(`[captains] archive of ${workspaceId} failed`, error));
}

// A Dependency Request is a ticket whose source is dep:<ticket>. When it closes, the Capitán of
// the ticket that asked for it hears about it.
async function notifyDependents(crew: Crew, paseo: PaseoApi, ticket: Ticket) {
  if (!ticket.source.startsWith("dep:")) return;
  const state = await crew.state();
  const requester = state.ticket(ticket.source.slice("dep:".length));
  const captain = requester?.captainId ? state.captain(requester.captainId) : null;
  if (!requester || !captain?.agentId) return;
  await crew.tell(
    paseo,
    captain,
    `[Dependencia] ${ticket.id} (${ticket.title}), que pediste para ${requester.id}, quedó ${ticket.status}.${ticket.summary ? ` ${ticket.summary}` : ""}`,
  );
}

// Bodega folders of tickets closed more than `days` ago. Build logs and diffs are evidence while
// a ticket is open; after that the Bitácora and the PRs keep the record.
export async function pruneBodega(crew: Crew, days: number) {
  const state = await crew.state();
  const layout = await crew.layout();
  if (!existsSync(layout.bodega)) return;
  for (const entry of await readdir(layout.bodega)) {
    if (entry === "sin-ticket") {
      await pruneLoose(path.join(layout.bodega, entry), days);
      continue;
    }
    const ticket = state.ticket(entry);
    if (!ticket || (ticket.status !== "hecho" && ticket.status !== "descartado")) continue;
    if (Date.now() - Date.parse(ticket.updatedAt) < days * DAY_MS) continue;
    const dir = path.join(layout.bodega, entry);
    if (!(await stat(dir)).isDirectory()) continue;
    await rm(dir, { recursive: true, force: true });
    console.log(`[captains] pruned Bodega of ${entry}`);
  }
}

// Work done outside any ticket has no close date; its folders go once untouched for `days`.
async function pruneLoose(dir: string, days: number) {
  for (const entry of await readdir(dir)) {
    const child = path.join(dir, entry);
    const info = await stat(child);
    if (!info.isDirectory() || Date.now() - info.mtimeMs < days * DAY_MS) continue;
    await rm(child, { recursive: true, force: true });
    console.log(`[captains] pruned Bodega of sin-ticket/${entry}`);
  }
}
