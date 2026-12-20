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
  const workspaces = new Set<string>();
  for (const marinero of marineros) {
    const ref = paseo.agents.ref(marinero.agentId);
    await ref.refresh().catch(() => null);
    if (ref.workspaceId) workspaces.add(ref.workspaceId);
    await ref
      .archive()
      .then(({ archivedAt }) => state.archiveMarinero(marinero.agentId, archivedAt))
      .catch((error: unknown) =>
        console.error(`[captains] archive of ${marinero.agentId} failed`, error),
      );
  }
  if (ticket.status === "hecho") {
    for (const workspaceId of workspaces) await releaseWorktree(crew, paseo, workspaceId);
  }
  await notifyDependents(crew, paseo, ticket);
}

async function releaseWorktree(crew: Crew, paseo: PaseoApi, workspaceId: string) {
  const ref = paseo.workspaces.ref(workspaceId);
  await ref.refresh().catch(() => null);
  // Only worktrees: never the checkout a Capitán works from.
  if (ref.current()?.workspaceKind !== "worktree") return;
  // Marineros of other tickets may share a feature's worktree.
  const state = await crew.state();
  for (const marinero of state.marineros().filter((item) => !item.archivedAt)) {
    const agent = paseo.agents.ref(marinero.agentId);
    await agent.refresh().catch(() => null);
    if (agent.workspaceId === workspaceId) return;
  }
  await paseo.workspaces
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
