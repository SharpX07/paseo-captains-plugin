import { CLOSE_HINT, type Crew, type PaseoApi } from "./crew";
import { deleteBranch, mergePr, openPrsOnBase, prFacts, retargetPr, updateBranch } from "./github";
import type { Ticket } from "./state";

// A ticket mergeando this long without finishing stops and goes back to its Capitán.
const MERGE_TIMEOUT_MS = 60 * 60_000;

type Step =
  | { kind: "hecho" }
  | { kind: "esperar" }
  | { kind: "detener"; pr: string; reason: string };

// Carries out Miguel's merge order one PR at a time, in the order the Capitán gave. Branch
// protection may require each PR to be up to date with its base and green, and merging the first
// PR of a stack moves the rest, so each pass reads GitHub again and does one thing: merge, update
// a branch that fell behind, wait for CI, or stop on a conflict or a red check. It keeps no state
// of its own: the ticket stays mergeando until every PR is merged.
export class Merger {
  private readonly running = new Set<string>();

  constructor(private readonly crew: Crew) {}

  async sweep(paseo: PaseoApi) {
    const state = await this.crew.state();
    for (const ticket of state.tickets()) {
      if (ticket.status === "mergeando") await this.advance(paseo, ticket.id);
    }
  }

  async advance(paseo: PaseoApi, ticketId: string) {
    if (this.running.has(ticketId)) return;
    this.running.add(ticketId);
    try {
      const state = await this.crew.state();
      const ticket = state.ticket(ticketId);
      if (!ticket || ticket.status !== "mergeando") return;
      const step = await this.step(ticket).catch((error: unknown): Step => {
        console.error(`[captains] merge ${ticketId}: ${String(error)}`);
        return { kind: "esperar" };
      });
      if (step.kind === "esperar") {
        if (Date.now() - Date.parse(ticket.updatedAt) > MERGE_TIMEOUT_MS) {
          await this.stop(
            paseo,
            ticket,
            ticket.prs.at(-1)?.url ?? "",
            "el merge lleva más de una hora sin terminar",
          );
        }
        return;
      }
      if (step.kind === "detener") {
        await this.stop(paseo, ticket, step.pr, step.reason);
        return;
      }
      state.updateTicket(ticket.id, { status: "hecho" });
      await this.crew.ticketEnded(paseo, ticket.id);
      const captain = ticket.captainId ? state.captain(ticket.captainId) : null;
      if (captain?.agentId) {
        await this.crew.tell(
          paseo,
          captain,
          `[Buzón] ${ticket.id} está mergeado (${ticket.prs.map((pr) => pr.url).join(", ")}). Actualiza tu plan.md y cierra el ticket. ${CLOSE_HINT}`,
        );
      }
    } finally {
      this.running.delete(ticketId);
    }
  }

  private async step(ticket: Ticket): Promise<Step> {
    for (const [index, pr] of ticket.prs.entries()) {
      const facts = await prFacts(pr.url);
      if (facts.state === "MERGED") continue;
      if (facts.state !== "OPEN")
        return { kind: "detener", pr: pr.url, reason: `está ${facts.state}` };
      switch (facts.mergeState) {
        case "CLEAN":
        case "HAS_HOOKS":
        case "UNSTABLE":
          await mergePr(pr.url);
          await this.restack(ticket, index, facts.head, facts.base);
          return index === ticket.prs.length - 1 ? { kind: "hecho" } : { kind: "esperar" };
        case "BEHIND":
          await updateBranch(pr.url);
          return { kind: "esperar" };
        case "DIRTY":
          return { kind: "detener", pr: pr.url, reason: "tiene conflictos con su base" };
        case "BLOCKED":
          if (facts.checks === "rojo") {
            return {
              kind: "detener",
              pr: pr.url,
              reason: `la CI falla: ${facts.failedChecks.join(", ")}`,
            };
          }
          if (facts.checks === "verde") {
            return {
              kind: "detener",
              pr: pr.url,
              reason: "GitHub lo bloquea con la CI en verde (¿falta una aprobación?)",
            };
          }
          return { kind: "esperar" };
        default:
          return { kind: "esperar" };
      }
    }
    return { kind: "hecho" };
  }

  // Every open PR based on the merged branch moves onto its base before the branch goes away:
  // deleting a branch first would close them. That includes PRs of other tickets stacked on it
  // (SBX-12's PR sat on SBX-11's branch). If one cannot be moved, the branch stays.
  private async restack(ticket: Ticket, index: number, head: string, base: string) {
    const url = ticket.prs[index].url;
    try {
      for (const stacked of await openPrsOnBase(url, head)) await retargetPr(stacked, base);
    } catch (error) {
      console.error(
        `[captains] could not move the PRs based on ${head}; keeping the branch`,
        error,
      );
      return;
    }
    await deleteBranch(url, head).catch((error: unknown) =>
      console.error(`[captains] could not delete ${head}`, error),
    );
  }

  private async stop(paseo: PaseoApi, ticket: Ticket, pr: string, reason: string) {
    const state = await this.crew.state();
    state.updateTicket(ticket.id, { status: "ejecutando" });
    const captain = ticket.captainId ? state.captain(ticket.captainId) : null;
    this.crew.notify({
      title: `El merge de ${ticket.id} se detuvo`,
      body: `${pr}: ${reason}`,
      key: `merge-stop:${ticket.id}:${Date.now()}`,
      tab: "tickets",
    });
    if (captain?.agentId) {
      await this.crew.tell(
        paseo,
        captain,
        `[Buzón] El merge de ${ticket.id} se detuvo en ${pr}: ${reason}. Los PRs anteriores de la pila ya quedaron mergeados. Arregla la rama con un Marinero y vuelve a marcar pr_abierto con los PRs que faltan, en orden.`,
      );
    }
  }
}
