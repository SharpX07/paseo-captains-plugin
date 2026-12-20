import type { Crew, PaseoApi } from "./crew";
import type { Captain, Marinero, TicketStatus, VigiaEvent, VigiaKind } from "./state";

// Events that break the batch and wake the Capitán at once.
const URGENT: ReadonlySet<VigiaKind> = new Set([
  "fallo",
  "bloqueado",
  "cambio_contrato",
  "permiso",
]);

export const VIGIA_LABELS: Record<VigiaKind, string> = {
  hecho: "terminó",
  sin_reporte: "terminó el turno sin reportar",
  fallo: "FALLÓ",
  bloqueado: "está BLOQUEADO",
  cambio_contrato: "pide un CAMBIO DE CONTRATO",
  permiso: "espera un PERMISO",
};

// Tickets a Capitán still has to move; the heartbeat only wakes Capitanes with one of these.
const IN_FLIGHT: ReadonlySet<TicketStatus> = new Set([
  "nuevo",
  "planificando",
  "ejecutando",
  "verificando",
  "bloqueado",
]);

// A Marinero marked as working whose agent is idle for this long lost its turn.after event,
// usually because the plugin was down when the turn ended.
const LOST_TURN_MS = 2 * 60_000;

function minutesSince(iso: string): number {
  return (Date.now() - Date.parse(iso)) / 60_000;
}

function line(event: VigiaEvent): string {
  const who = `Marinero ${event.agentId.slice(0, 8)}${event.ticketId ? ` (${event.ticketId})` : ""}`;
  return `- ${who} ${VIGIA_LABELS[event.kind]}: ${event.text}`;
}

// The Vigía decides when a Capitán hears from its Marineros. It is code, not a model: routine
// results wait in SQLite until the batch fills, the window ends or no Marinero is left working;
// failures, blocks, change requests and permissions wake the Capitán at once. It does nothing
// while the wake mode is native, because then Paseo's subscription already wakes the Capitán.
export class Vigia {
  private readonly flushing = new Set<string>();

  constructor(private readonly crew: Crew) {}

  async active(): Promise<boolean> {
    return (await this.crew.settings()).wake.mode === "vigia";
  }

  async observe(marinero: Marinero, kind: VigiaKind, text: string) {
    if (!(await this.active())) return;
    const state = await this.crew.state();
    state.insertVigiaEvent({
      captainId: marinero.captainId,
      agentId: marinero.agentId,
      ticketId: marinero.ticketId,
      kind,
      urgent: URGENT.has(kind),
      text,
    });
  }

  // Delivers a Capitán's pending events if any rule says it is time.
  async flush(paseo: PaseoApi, captainId: string) {
    if (this.flushing.has(captainId)) return;
    this.flushing.add(captainId);
    try {
      const state = await this.crew.state();
      const { wake } = await this.crew.settings();
      const events = state.pendingVigiaEvents(captainId);
      if (events.length === 0) return;
      const captain = state.captain(captainId);
      if (!captain?.agentId) return;
      const due =
        events.some((event) => event.urgent) ||
        events.length >= wake.batchSize ||
        minutesSince(events[0].createdAt) >= wake.windowMinutes ||
        state.busyMarinerosOf(captainId).length === 0;
      if (!due) return;
      await this.crew.tell(paseo, captain, message(events));
      state.markVigiaDelivered(events.map((event) => event.id));
      state.markCaptainWoken(captainId);
    } finally {
      this.flushing.delete(captainId);
    }
  }

  // The timer's pass: flush what is due, recover lost turns and beat the heartbeat.
  async sweep(paseo: PaseoApi) {
    if (!(await this.active())) return;
    const state = await this.crew.state();
    await this.recoverLostTurns(paseo);
    for (const captainId of state.captainsWithPendingVigia()) {
      await this.flush(paseo, captainId);
    }
    for (const captain of state.captains()) {
      await this.heartbeat(paseo, captain);
    }
  }

  private async recoverLostTurns(paseo: PaseoApi) {
    const state = await this.crew.state();
    for (const captain of state.captains()) {
      for (const marinero of state.busyMarinerosOf(captain.id)) {
        // The Estaciones watch their own Marineros.
        if (marinero.serverId) continue;
        if (Date.now() - Date.parse(marinero.updatedAt) < LOST_TURN_MS) continue;
        const refreshed = await paseo.agents
          .ref(marinero.agentId)
          .refresh()
          .catch(() => null);
        const status = refreshed?.agent.status;
        if (!status || status === "running" || status === "initializing") continue;
        state.updateMarinero(marinero.agentId, { status: "sin_reporte" });
        await this.observe(marinero, "sin_reporte", `su agente quedó en estado ${status}`);
      }
    }
  }

  // Wakes an idle Capitán that has tickets in flight and has not been woken for a while. Hook
  // events are not replayed, so this is the safety net for anything the plugin missed.
  private async heartbeat(paseo: PaseoApi, captain: Captain) {
    if (!captain.agentId) return;
    const state = await this.crew.state();
    const { wake } = await this.crew.settings();
    const tickets = state
      .tickets()
      .filter((ticket) => ticket.captainId === captain.id && IN_FLIGHT.has(ticket.status))
      // A ticket waiting on Miguel has nothing for its Capitán to check.
      .filter((ticket) => !state.asks("pendiente").some((ask) => ask.ticketId === ticket.id));
    if (tickets.length === 0) return;
    const last = [captain.wokenAt, state.lastTurnAt(captain.agentId), captain.createdAt]
      .filter((value): value is string => value !== null)
      .sort()
      .at(-1)!;
    if (minutesSince(last) < wake.heartbeatMinutes) return;
    const refreshed = await paseo.agents
      .ref(captain.agentId)
      .refresh()
      .catch(() => null);
    if (refreshed?.agent.status !== "idle") return;
    const marineros = state.marineros(captain.id).filter((marinero) => !marinero.archivedAt);
    const crewLines = marineros.map(
      (marinero) =>
        `- Marinero ${marinero.agentId.slice(0, 8)}${marinero.ticketId ? ` (${marinero.ticketId})` : ""}: ${marinero.status}`,
    );
    await this.crew.tell(
      paseo,
      captain,
      [
        `[Vigía] Latido: llevas ${Math.round(minutesSince(last))} minutos sin avisos y tienes tickets en curso: ${tickets.map((ticket) => `${ticket.id} (${ticket.status})`).join(", ")}.`,
        ...(crewLines.length > 0 ? ["Tus Marineros:", ...crewLines] : []),
        "Revisa si algo quedó parado. Si todo sigue su curso, termina el turno sin hacer nada más.",
      ].join("\n"),
    );
    state.markCaptainWoken(captain.id);
  }
}

function message(events: VigiaEvent[]): string {
  const urgent = events.filter((event) => event.urgent);
  const routine = events.filter((event) => !event.urgent);
  const parts: string[] = [];
  if (urgent.length > 0) {
    parts.push(`[Vigía] Atención: ${urgent.length} aviso(s) que necesitan decisión.`);
    parts.push(...urgent.map(line));
  }
  if (routine.length > 0) {
    parts.push(
      urgent.length > 0
        ? "Además, de rutina:"
        : `[Vigía] ${routine.length} aviso(s) de rutina de tus Marineros:`,
    );
    parts.push(...routine.map(line));
  }
  parts.push("Usa inspect_marinero si necesitas más detalle.");
  return parts.join("\n");
}
