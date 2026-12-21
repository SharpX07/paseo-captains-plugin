import type { CrewMember } from "../shared/rpc";
import type { Tone } from "./kit";

// What the details panel says about a Marinero, as pure functions: the card shows only this.

export interface Phase {
  label: string;
  tone: Tone;
  // Working right now, so whatever report it wrote earlier is not about this work.
  active: boolean;
}

const REPORTED: Record<string, Phase> = {
  hecho: { label: "Terminó", tone: "success", active: false },
  bloqueado: { label: "Bloqueado", tone: "warning", active: false },
  cambio_contrato: { label: "Pide cambio", tone: "warning", active: false },
  sin_reporte: { label: "Sin reporte", tone: "danger", active: false },
};

const WORKING: Phase = { label: "Trabajando", tone: "accent", active: true };

// Paseo's live view wins; the harness record fills in when the Marinero is on an estación.
export function phaseOf(marinero: CrewMember): Phase {
  if (marinero.archivedAt) return { label: "Archivado", tone: "neutral", active: false };
  const live = marinero.live;
  if (live?.status === "error") return { label: "Error", tone: "danger", active: false };
  if (live && live.permissions > 0) return { label: "Pide permiso", tone: "warning", active: true };
  if (live?.status === "running" || live?.status === "initializing") return WORKING;
  if (live?.status === "closed") return { label: "Cerrado", tone: "neutral", active: false };
  if (!live && marinero.serverId && marinero.status === "trabajando") return WORKING;
  const reported = REPORTED[marinero.status];
  if (reported) return reported;
  if (!live) return { label: "Sin agente", tone: "warning", active: false };
  return { label: "Esperando", tone: "neutral", active: false };
}

export function crewGroups(all: readonly CrewMember[]) {
  const alive = all.filter((marinero) => !marinero.archivedAt);
  const working = alive.filter((marinero) => phaseOf(marinero).active);
  return {
    alive,
    working,
    idle: alive.filter((marinero) => !working.includes(marinero)),
    archived: all.filter((marinero) => marinero.archivedAt),
  };
}

// The ticket is the name; the title only adds something when it says more than the ticket.
export function marineroName(marinero: CrewMember) {
  return marinero.ticketId ?? marinero.title ?? `Marinero ${marinero.agentId.slice(0, 8)}`;
}

export function extraTitle(marinero: CrewMember) {
  return marinero.title && marinero.title !== marinero.ticketId ? marinero.title : null;
}

// How long it has been at it while it works; how long since it stopped otherwise.
export function clockOf(marinero: CrewMember, phase: Phase) {
  return phase.active ? marinero.createdAt : marinero.updatedAt;
}

export function summaryHeading(phase: Phase) {
  return phase.active ? "Reporte anterior" : "Resumen";
}

const CI: Record<NonNullable<CrewMember["pr"]>["checks"], { label: string; tone: Tone }> = {
  verde: { label: "CI verde", tone: "success" },
  pendiente: { label: "CI corriendo", tone: "accent" },
  rojo: { label: "CI rojo", tone: "danger" },
};

export function prChip(pr: NonNullable<CrewMember["pr"]>) {
  const ci = CI[pr.checks];
  return { label: `PR #${pr.number} · ${ci.label}`, tone: ci.tone };
}

export function prNumber(url: string) {
  return /\/pull\/(\d+)/.exec(url)?.[1] ?? null;
}

export function prsLabel(prs: readonly { url: string }[]) {
  const numbers = prs.map((pr) => prNumber(pr.url));
  return numbers.every(Boolean)
    ? `PR ${numbers.map((n) => `#${n}`).join(", ")}`
    : `${prs.length} PRs`;
}

// A long text cut at a word, for the places that must not become a wall of it.
export function clip(text: string, max: number) {
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(" "), max / 2))}…`;
}
