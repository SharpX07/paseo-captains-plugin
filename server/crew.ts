import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import type { PluginHandlerContext, PluginServerContext } from "@getpaseo/plugin/server";
import type { CaptainsSettings } from "../shared/settings";
import { commitFiles, seedFiles } from "./bitacora";
import {
  type Contract,
  type ContractBody,
  contractBodySchema,
  diffContracts,
  latestContract,
} from "./contracts";
import { type ChecksState, prFacts } from "./github";
import type { Started } from "./harness";
import { Inspector, type Verdict } from "./inspector";
import { endTicket, releaseCrew } from "./cleanup";
import { Merger } from "./merger";
import { type Route, routeByRules, routeWithPractico } from "./practico";
import { captainPrompt, ticketMessage } from "./prompts";
import { ensureProfiles, providerFor } from "./profiles";
import { RFC_NONE, type Rfc, rfcMarkdown, rfcPath } from "./rfc";
import { Stations } from "./stations";
import { Vigia } from "./vigia";
import type {
  Ask,
  AskKind,
  Captain,
  Marinero,
  MarineroStatus,
  State,
  Ticket,
  TicketKind,
  TicketStatus,
} from "./state";

export const MERGE_YES = "Mergear";
export const CONTRACT_YES = "Aprobar";
export const CONTRACT_NO = "Rechazar";
export const MERGE_NO = "Todavía no";

const CLOSED_STATUSES = new Set<string>(["hecho", "descartado"]);
// Tickets whose PRs the harness has not been told to merge: a merge on GitHub surprises it.
const WATCH_MERGE_STATUSES = new Set<string>(["verificando", "pr_abierto"]);
const MERGE_CHECK_MS = 5 * 60_000;

// What a Capitán reads whenever a ticket of its own closes or should close.
export const CLOSE_HINT =
  "Para cerrarlo usa ticket_update con hecho o descartado; en keep pasa los Marineros que quieras conservar con su worktree. El resto se archiva y sus worktrees se liberan. Mientras no lo cierres, sus Marineros y worktrees se quedan como están.";

export type PaseoApi = PluginHandlerContext["paseo"];

function turnRole(captain: unknown, marinero: unknown, tagged: string | undefined) {
  if (captain) return "capitan";
  if (marinero) return "marinero";
  if (tagged === "inspector" || tagged === "practico") return tagged;
  return null;
}
type Notifications = PluginServerContext["notifications"];

// Tickets a Capitán still has to move.
export const IN_FLIGHT_STATUSES: ReadonlySet<TicketStatus> = new Set([
  "nuevo",
  "planificando",
  "ejecutando",
  "verificando",
  "pr_abierto",
  "mergeando",
  "bloqueado",
]);

// How many of these agents Paseo reports in a turn. An agent it cannot find counts as stopped.
async function countRunning(paseo: PaseoApi, agentIds: string[]) {
  const statuses = await Promise.all(
    agentIds.map(async (id) => {
      const refreshed = await paseo.agents
        .ref(id)
        .refresh()
        .catch(() => null);
      return refreshed?.agent.status ?? null;
    }),
  );
  return statuses.filter((status) => status === "running" || status === "initializing").length;
}

const PR_BADGE_TTL_MS = 30_000;

interface PrBadge {
  number: number;
  url: string;
  checks: ChecksState;
  head: string;
}

export class CrewError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CrewError";
  }
}

export interface CrewDeps {
  started: () => Promise<Started>;
  settings: () => Promise<CaptainsSettings>;
  notifications: Notifications;
}

// What the harness does on behalf of the RPCs, the hooks and the agent tools. It owns no timers;
// the plugin entry calls `retireExpiredAsks` on its own schedule.
export class Crew {
  private profilesFor: string | null = null;
  private readonly triaging = new Set<string>();
  readonly inspector: Inspector;
  readonly merger: Merger;
  readonly vigia: Vigia;
  readonly stations: Stations;

  constructor(private readonly deps: CrewDeps) {
    this.inspector = new Inspector(this);
    this.merger = new Merger(this);
    this.vigia = new Vigia(this);
    this.stations = new Stations(this);
  }

  private readonly prBadges = new Map<string, { at: number; badge: Promise<PrBadge | null> }>();

  // The panel polls every few seconds; GitHub is asked about a PR once per PR_BADGE_TTL_MS.
  private prBadge(url: string) {
    const hit = this.prBadges.get(url);
    if (hit && Date.now() - hit.at < PR_BADGE_TTL_MS) return hit.badge;
    const badge = prFacts(url)
      .then((facts) => ({ number: facts.number, url, checks: facts.checks, head: facts.head }))
      .catch(() => null);
    this.prBadges.set(url, { at: Date.now(), badge });
    return badge;
  }

  // The PR each live Marinero opened, found among its ticket's PRs by branch; null when none
  // matches or GitHub does not answer.
  async marineroPrs(
    marineros: readonly {
      ticketId: string | null;
      branch: string | null;
      archivedAt?: string | null;
    }[],
  ) {
    const state = await this.state();
    return Promise.all(
      marineros.map(async (marinero) => {
        const ticket =
          marinero.ticketId && !marinero.archivedAt ? state.ticket(marinero.ticketId) : null;
        if (!ticket || ticket.prs.length === 0) return null;
        const badges = (await Promise.all(ticket.prs.map((pr) => this.prBadge(pr.url)))).filter(
          (badge) => badge !== null,
        );
        const sole = badges.length === 1 ? badges[0] : undefined;
        const mine = marinero.branch
          ? badges.find((badge) => badge.head === marinero.branch)
          : sole;
        return mine ? { number: mine.number, url: mine.url, checks: mine.checks } : null;
      }),
    );
  }

  // Once, when a ticket reaches hecho or descartado: asks out of the Buzón, dependents told.
  async ticketEnded(paseo: PaseoApi, ticketId: string) {
    const ticket = (await this.state()).ticket(ticketId);
    if (!ticket || !CLOSED_STATUSES.has(ticket.status)) return;
    await endTicket(this, paseo, ticket).catch((error: unknown) =>
      console.error(`[captains] ending ${ticketId} failed`, error),
    );
  }

  // Archives the Marineros of a closed ticket except `keep`, and gives back their worktrees.
  async releaseCrew(paseo: PaseoApi, ticketId: string, keep: string[] = []): Promise<boolean> {
    const ticket = (await this.state()).ticket(ticketId);
    if (!ticket || !CLOSED_STATUSES.has(ticket.status)) return false;
    return releaseCrew(this, paseo, ticket, new Set(keep)).catch((error: unknown) => {
      console.error(`[captains] releasing the crew of ${ticketId} failed`, error);
      return false;
    });
  }

  private mergeCheckAt = 0;

  // Tickets whose PRs were merged on GitHub, outside the Buzón, are reported to their Capitán
  // once. Nothing is closed or released here: the Capitán decides, and Miguel otherwise.
  async watchOutsideMerges(paseo: PaseoApi) {
    const state = await this.state();
    if (Date.now() - this.mergeCheckAt < MERGE_CHECK_MS) return;
    this.mergeCheckAt = Date.now();
    for (const ticket of state.tickets()) {
      if (!WATCH_MERGE_STATUSES.has(ticket.status) || ticket.mergedNoticeAt) continue;
      if (ticket.prs.length === 0) continue;
      const facts = await Promise.all(ticket.prs.map((pr) => prFacts(pr.url))).catch(() => null);
      if (!facts?.every((pr) => pr.state === "MERGED")) continue;
      const captain = ticket.captainId ? state.captain(ticket.captainId) : null;
      if (!captain?.agentId) continue;
      await this.tell(
        paseo,
        captain,
        `[Buzón] Los PRs de ${ticket.id} se mergearon en GitHub, fuera del Buzón (${ticket.prs.map((pr) => pr.url).join(", ")}). Si el ticket está terminado, ciérralo. ${CLOSE_HINT}`,
      );
      state.markMergedNotice(ticket.id);
    }
  }

  // A ticket in another Capitán's domain, filed on behalf of one of this Capitán's tickets. Its
  // Capitán hears about it as any other ticket; the requester hears when it closes.
  async dependencyRequest(
    paseo: PaseoApi,
    input: { from: Captain; ticket: Ticket; to: string; id: string; title: string; body: string },
  ) {
    const state = await this.state();
    const target = state.captain(input.to);
    if (!target) throw new CrewError(`No existe el Capitán ${input.to}`);
    if (target.id === input.from.id) throw new CrewError("Una dependencia es para otro Capitán");
    return this.createTicket(paseo, {
      captainId: target.id,
      labels: [],
      id: input.id,
      title: input.title,
      body: `${input.body}\n\nDependency Request de ${input.from.id} para ${input.ticket.id}. Si cambia un contrato congelado, escala a Miguel.`,
      idempotencyKey: `dep:${input.ticket.id}:${input.id}`,
      source: `dep:${input.ticket.id}`,
    });
  }

  // A notification that opens the bridge screen on one of its tabs.
  notify(input: { title: string; body: string; key: string; tab: string }) {
    this.deps.notifications
      .send({
        title: input.title,
        body: input.body,
        key: input.key,
        open: { type: "screen", screenId: "status", params: { tab: input.tab } },
      })
      .catch((error: unknown) => console.error("[captains] notification failed", error));
  }

  async state(): Promise<State> {
    const started = await this.deps.started();
    if (!started.state) throw new CrewError(`El estado no está listo: ${started.errors.state}`);
    return started.state;
  }

  async layout() {
    return (await this.deps.started()).layout;
  }

  settings() {
    return this.deps.settings();
  }

  // Patches the provider profiles once per settings value.
  async ensureProfiles(paseo: PaseoApi) {
    const settings = await this.deps.settings();
    const key = JSON.stringify([settings.roles, settings.wake.mode]);
    if (this.profilesFor === key) return;
    await ensureProfiles(paseo, settings);
    this.profilesFor = key;
  }

  // Captains

  async createCaptain(
    paseo: PaseoApi,
    input: { id: string; domain: string; repo: string; avatarShape?: string; avatarColor?: string },
  ) {
    const state = await this.state();
    if (state.captain(input.id)) throw new CrewError(`Ya existe el Capitán ${input.id}`);
    const repo = path.resolve(input.repo);
    if (!existsSync(path.join(repo, ".git"))) {
      throw new CrewError(`${repo} no es un repo git`);
    }
    await this.ensureProfiles(paseo);
    const layout = await this.layout();
    await seedFiles(
      layout.bitacora,
      [
        {
          relative: `captains/${input.id}/plan.md`,
          content: `# Plan de ${input.id}\n\nSin tickets en curso.\n`,
        },
        {
          relative: `captains/${input.id}/rules.md`,
          content: `# Reglas de ${input.id}\n\nReglas propias de este Capitán. Se agregan cuando falta una al corregir a un Marinero.\n`,
        },
        {
          relative: `domains/${input.domain}/digest.md`,
          content: `# Dominio ${input.domain}\n\nRepo: ${repo}\n\nResumen del dominio: módulos, interfaces públicas, dependencias y decisiones vigentes.\n`,
        },
      ],
      `Bitácora: alta del Capitán ${input.id}`,
    );
    const captain = state.insertCaptain({ ...input, repo });
    const settings = await this.deps.settings();
    const agent = await paseo.agents.create({
      config: { provider: providerFor(settings, "capitan") },
      cwd: repo,
      title: `Capitán ${input.id}`,
      // A Capitán is not a thread: the app shows it in its own sidebar section, and opens its
      // chat by id. Its Marineros pass background false so they stay ordinary threads.
      background: true,
      labels: { "captains.role": "capitan", "captains.captain": input.id },
      metadata: { captains: { role: "capitan", captain: input.id } },
    });
    state.setCaptainAgent(captain.id, agent.id);
    return state.captain(captain.id)!;
  }

  // Capitanes and local Marineros in a turn on this daemon, for the Capitanía's agent limit.
  async runningAgents(paseo: PaseoApi) {
    const state = await this.state();
    const marineros = state
      .marineros()
      .filter((marinero) => !marinero.archivedAt && !marinero.serverId)
      .map((marinero) => marinero.agentId);
    const captains = state.captains().flatMap((captain) => captain.agentId ?? []);
    const [runningCaptains, runningMarineros] = await Promise.all([
      countRunning(paseo, captains),
      countRunning(paseo, marineros),
    ]);
    return { captains: runningCaptains, marineros: runningMarineros };
  }

  async setCaptainAvatar(id: string, avatar: { shape: string; color: string }) {
    const state = await this.state();
    if (!state.captain(id)) throw new CrewError(`No existe el Capitán ${id}`);
    state.setCaptainAvatar(id, avatar);
    return state.captain(id)!;
  }

  async markCaptainRead(id: string, at: string) {
    const state = await this.state();
    if (!state.captain(id)) throw new CrewError(`No existe el Capitán ${id}`);
    state.markCaptainRead(id, at);
  }

  // Miguel retires a Capitán by hand. It must have nothing in flight: no open ticket and no
  // Marinero still working. Its agent is archived; its row stays for the history it owns.
  async retireCaptain(paseo: PaseoApi, id: string) {
    const state = await this.state();
    const captain = state.captain(id);
    if (!captain || captain.retiredAt) throw new CrewError(`No existe el Capitán ${id}`);
    const open = state
      .tickets()
      .filter((ticket) => ticket.captainId === id && !CLOSED_STATUSES.has(ticket.status));
    if (open.length > 0) {
      throw new CrewError(
        `${id} tiene ${open.length} tickets abiertos (${open.map((ticket) => ticket.id).join(", ")}). Ciérralos o reasígnalos antes de darlo de baja.`,
      );
    }
    const working = state.busyMarinerosOf(id);
    if (working.length > 0) {
      throw new CrewError(
        `${id} tiene ${working.length} Marineros trabajando. Espera a que terminen.`,
      );
    }
    if (captain.agentId) {
      await paseo.agents
        .ref(captain.agentId)
        .archive()
        .catch((error: unknown) => {
          throw new CrewError(
            `No pude archivar el agente de ${id}: ${error instanceof Error ? error.message : String(error)}`,
          );
        });
    }
    state.retireCaptain(id);
  }

  async captainPromptFor(captain: Captain) {
    const layout = await this.layout();
    const settings = await this.deps.settings();
    return captainPrompt({
      captain,
      bitacora: layout.bitacora,
      bodega: layout.bodega,
      marineroModel: settings.roles.marinero.model,
      wake: settings.wake.mode,
      maxPrLines: settings.verification.maxPrLines,
    });
  }

  // Tells Miguel once per Capitán and day that the budget stopped a Marinero.
  notifyBudget(captain: Captain, reason: string) {
    const day = new Date().toISOString().slice(0, 10);
    this.deps.notifications
      .send({
        title: `Presupuesto: ${captain.id} no puede lanzar Marineros`,
        body: reason,
        key: `budget:${captain.id}:${day}`,
        open: { type: "screen", screenId: "status", params: { tab: "consumo" } },
      })
      .catch((error: unknown) => console.error("[captains] notification failed", error));
  }

  // Tickets

  async createTicket(
    paseo: PaseoApi,
    input: {
      captainId?: string;
      labels: string[];
      id: string;
      title: string;
      body: string;
      idempotencyKey?: string;
      kind?: TicketKind;
      source?: string;
      // The assigned Capitán is the one filing the ticket in its own turn: it already knows.
      selfFiled?: boolean;
    },
  ): Promise<{ ticket: Ticket; created: boolean }> {
    const state = await this.state();
    if (input.idempotencyKey) {
      const existing = state.ticketByIdempotencyKey(input.idempotencyKey);
      if (existing) return { ticket: existing, created: false };
    }
    if (state.ticket(input.id)) throw new CrewError(`Ya existe el ticket ${input.id}`);
    const captain = input.captainId ? state.captain(input.captainId) : null;
    if (input.captainId && !captain?.agentId) {
      throw new CrewError(`No hay Capitán ${input.captainId} con agente`);
    }
    const ticket = state.insertTicket({
      id: input.id,
      kind: input.kind ?? "ticket",
      source: input.source ?? "manual",
      title: input.title,
      body: input.body,
      captainId: null,
      idempotencyKey: input.idempotencyKey ?? null,
    });
    if (captain) {
      if (input.selfFiled) {
        await this.assign(paseo, ticket, captain, "lo creó el propio Capitán", false);
      } else {
        await this.assign(paseo, ticket, captain, "asignado a mano");
      }
    } else {
      // Triage can take a minute when the Práctico agent runs; the RPC answers at once.
      void this.triage(paseo, ticket, input.labels).catch((error: unknown) =>
        console.error(`[captains] triage of ${ticket.id} failed`, error),
      );
    }
    return { ticket: state.ticket(ticket.id)!, created: true };
  }

  // Tickets left in triage without a routing ask (a failed Práctico, a restart mid-triage) are
  // routed again. Labels are not stored, so the retry routes on the text alone.
  async retryTriage(paseo: PaseoApi) {
    const state = await this.state();
    for (const ticket of state.tickets()) {
      if (ticket.status !== "triaje" || state.pendingAsk(ticket.id, "ruteo")) continue;
      await this.triage(paseo, ticket, []);
    }
  }

  private async triage(paseo: PaseoApi, ticket: Ticket, labels: string[]) {
    if (this.triaging.has(ticket.id)) return;
    this.triaging.add(ticket.id);
    try {
      await this.triageOnce(paseo, ticket, labels);
    } finally {
      this.triaging.delete(ticket.id);
    }
  }

  // A domain can have several Capitanes; new work goes to the one with the fewest tickets in
  // flight. Ties keep the routed one.
  private leastLoaded(state: State, captains: Captain[], routed: Captain): Captain {
    const load = (captain: Captain) =>
      state
        .tickets()
        .filter(
          (ticket) => ticket.captainId === captain.id && IN_FLIGHT_STATUSES.has(ticket.status),
        ).length;
    return captains
      .filter((captain) => captain.domain === routed.domain)
      .reduce((best, captain) => (load(captain) < load(best) ? captain : best), routed);
  }

  private async triageOnce(paseo: PaseoApi, ticket: Ticket, labels: string[]) {
    const state = await this.state();
    const captains = state.captains().filter((captain) => captain.agentId);
    let route = routeByRules(ticket, labels, captains);
    if (!route) {
      const layout = await this.layout();
      route = await routeWithPractico({
        paseo,
        settings: await this.deps.settings(),
        bitacora: layout.bitacora,
        ticket,
        labels,
        captains,
      }).catch(
        (error: unknown): Route => ({
          kind: "ask",
          reason: `El Práctico falló: ${error instanceof Error ? error.message : String(error)}`,
        }),
      );
    }
    if (route.kind === "captain") {
      const by = route.by === "rules" ? "reglas" : "Práctico";
      const captain = route.pinned
        ? route.captain
        : this.leastLoaded(state, captains, route.captain);
      const balanced =
        captain.id === route.captain.id ? "" : `; el menos cargado de ${captain.domain}`;
      await this.assign(paseo, ticket, captain, `${by}: ${route.reason}${balanced}`);
      return;
    }
    if (captains.length === 0) return;
    await this.openAsk({
      captain: null,
      ticketId: ticket.id,
      kind: "ruteo",
      question: `¿Qué Capitán toma ${ticket.id}: ${ticket.title}?`,
      context: route.reason,
      options: captains.map((captain) => captain.id),
      recommendation: null,
      defaultOption: null,
      urgent: false,
      expiresInMinutes: null,
    });
  }

  private async assign(
    paseo: PaseoApi,
    ticket: Ticket,
    captain: Captain,
    why: string,
    notify = true,
  ) {
    const state = await this.state();
    state.assignTicket(ticket.id, captain.id, `Ruteado a ${captain.id} (${why}).`);
    if (notify) await this.tell(paseo, captain, ticketMessage(ticket));
  }

  // Buzón

  async openAsk(input: {
    captain: Captain | null;
    ticketId: string | null;
    kind: AskKind;
    question: string;
    context: string | null;
    options: string[];
    recommendation: string | null;
    defaultOption: string | null;
    urgent: boolean;
    expiresInMinutes: number | null;
    proposal?: unknown;
  }): Promise<Ask> {
    const state = await this.state();
    const expiresAt =
      input.expiresInMinutes === null
        ? null
        : new Date(Date.now() + input.expiresInMinutes * 60_000).toISOString();
    const ask = state.insertAsk({
      captainId: input.captain?.id ?? null,
      ticketId: input.ticketId,
      kind: input.kind,
      question: input.question,
      context: input.context,
      options: input.options,
      recommendation: input.recommendation,
      defaultOption: input.defaultOption,
      urgent: input.urgent,
      expiresAt,
      proposal: input.proposal,
    });
    await this.deps.notifications
      .send({
        title: `${input.urgent ? "Urgente · " : ""}${input.captain?.id ?? "El Práctico"} pregunta`,
        body: input.question,
        key: ask.id,
        open: { type: "screen", screenId: "status", params: { tab: "buzon" } },
      })
      .catch((error: unknown) => console.error("[captains] notification failed", error));
    return ask;
  }

  // Miguel's merge order goes through the Buzón: the Capitán marks the ticket pr_abierto and
  // Miguel answers this ask. Agents never merge.
  async requestMerge(captain: Captain, ticket: Ticket, verdict?: Verdict) {
    const state = await this.state();
    const pending = state.pendingAsk(ticket.id, "merge");
    if (pending && !verdict) return;
    // A new verdict replaces the merge ask of an earlier round, so Miguel decides on what the
    // Inspector last approved.
    if (pending) state.closeAsk(pending.id, "retirada", null);
    const latest = state.latestInspection(ticket.id);
    const review =
      verdict ?? (latest?.status === "aprobado" ? (latest.verdict as Verdict) : undefined);
    const inspection = review
      ? [
          `Inspector: ${review.resumen}`,
          review.auditoria.length > 0
            ? `Leer línea por línea${review.dependencias ? " (toca dependencias)" : ""}: ${review.auditoria.join(", ")}`
            : null,
          latest?.reportPath ? `Reporte: ${latest.reportPath}` : null,
        ]
      : [];
    await this.openAsk({
      captain,
      ticketId: ticket.id,
      kind: "merge",
      question: `¿Mergeo ${ticket.id}: ${ticket.title}?`,
      context: [
        ticket.summary,
        ...inspection,
        `PRs en orden de merge:\n${ticket.prs.map((pr) => pr.url).join("\n")}`,
      ]
        .filter(Boolean)
        .join("\n\n"),
      options: [MERGE_YES, MERGE_NO],
      recommendation: null,
      defaultOption: null,
      urgent: review?.dependencias ?? false,
      expiresInMinutes: null,
    });
  }

  // A ticket left in pr_abierto without its merge ask (for example, from before a restart) gets
  // one again.
  async reconcileMergeAsks() {
    const state = await this.state();
    for (const ticket of state.tickets()) {
      if (ticket.status !== "pr_abierto" || !ticket.captainId) continue;
      const captain = state.captain(ticket.captainId);
      if (captain) await this.requestMerge(captain, ticket);
    }
  }

  private async headsChanged(ticket: Ticket): Promise<boolean> {
    const approved = await this.inspector.approvedHeads(ticket.id);
    if (!approved) return true;
    const current = await Promise.all(ticket.prs.map((pr) => prFacts(pr.url)));
    return current.some((pr, index) => pr.state === "OPEN" && pr.headSha !== approved[index]);
  }

  async answerAsk(paseo: PaseoApi, id: string, answer: string): Promise<Ask> {
    const state = await this.state();
    const pending = state.ask(id);
    if (pending?.status === "pendiente") {
      if (pending.kind === "merge" && answer === MERGE_YES) {
        return this.answerMerge(paseo, pending, answer);
      }
      if (pending.kind === "rfc" && pending.proposal) {
        const closed = this.closeOrThrow(state, id, answer);
        await this.decideRfc(paseo, closed, answer);
        return closed;
      }
      if (pending.kind === "contrato" && pending.proposal) {
        return this.answerAmendment(paseo, id, answer);
      }
      if (pending.kind === "ruteo") return this.answerRouting(paseo, pending, answer);
    }
    const ask = state.closeAsk(id, "respondida", answer);
    if (!ask) throw new CrewError(`El ask ${id} no existe o ya está cerrado`);
    await this.deliverAsk(paseo, ask, `[Buzón] Respuesta de Miguel a ${ask.id}: ${answer}`);
    return ask;
  }

  private closeOrThrow(state: State, id: string, answer: string): Ask {
    const closed = state.closeAsk(id, "respondida", answer);
    if (!closed) throw new CrewError(`El ask ${id} ya estaba cerrado`);
    return closed;
  }

  private async answerMerge(paseo: PaseoApi, pending: Ask, answer: string): Promise<Ask> {
    const state = await this.state();
    const ticket = pending.ticketId ? state.ticket(pending.ticketId) : null;
    if (!ticket || ticket.prs.length === 0) throw new CrewError("El ticket no tiene PRs");
    const settings = await this.deps.settings();
    const changed = settings.verification.inspector ? await this.headsChanged(ticket) : false;
    const closed = this.closeOrThrow(state, pending.id, answer);
    if (changed) {
      // Zero trust: the merge order covers what the Inspector approved, not later pushes.
      await this.inspector.start(paseo, ticket);
      await this.deliverAsk(
        paseo,
        closed,
        `[Buzón] Miguel ordenó mergear ${ticket.id}, pero los PRs cambiaron desde que el Inspector los aprobó. Lancé otra ronda del Inspector; si aprueba, Miguel recibe otra vez la orden de merge.`,
      );
      return closed;
    }
    state.updateTicket(ticket.id, { status: "mergeando" });
    this.merger
      .advance(paseo, ticket.id)
      .catch((error: unknown) => console.error(`[captains] merge ${ticket.id} failed`, error));
    return closed;
  }

  private async answerAmendment(paseo: PaseoApi, id: string, answer: string): Promise<Ask> {
    const state = await this.state();
    const closed = this.closeOrThrow(state, id, answer);
    if (answer !== CONTRACT_YES) {
      await this.deliverAsk(
        paseo,
        closed,
        `[Buzón] Miguel no aprobó la enmienda (${id}): ${answer}. El contrato vigente no cambia.`,
      );
      return closed;
    }
    const captain = closed.captainId ? state.captain(closed.captainId) : null;
    const proposal = closed.proposal as { body: unknown; reason: string };
    if (!captain || !closed.ticketId) throw new CrewError("La enmienda no tiene Capitán o ticket");
    const frozen = await this.freezeContract({
      captain,
      ticketId: closed.ticketId,
      body: contractBodySchema.parse(proposal.body),
      amendment: { ask: closed, reason: proposal.reason },
    });
    await this.deliverAsk(
      paseo,
      closed,
      `[Buzón] Miguel aprobó la enmienda: ${frozen.relative} está congelado. Avisa a los Marineros afectados del cambio, o relánzalos, para que trabajen sobre v${frozen.version}.`,
    );
    return closed;
  }

  private async answerRouting(paseo: PaseoApi, pending: Ask, answer: string): Promise<Ask> {
    const state = await this.state();
    const ticket = pending.ticketId ? state.ticket(pending.ticketId) : null;
    const captain = state.captain(answer);
    if (!ticket || !captain?.agentId) throw new CrewError(`No hay Capitán ${answer}`);
    const routed = this.closeOrThrow(state, pending.id, answer);
    await this.assign(paseo, ticket, captain, "lo decidió Miguel");
    return routed;
  }

  async retireExpiredAsks(paseo: PaseoApi) {
    const state = await this.state();
    for (const expired of state.expiredAsks(new Date().toISOString())) {
      const ask = state.closeAsk(expired.id, "retirada", expired.defaultOption);
      if (!ask) continue;
      const outcome = ask.defaultOption
        ? `se aplica la opción por defecto: ${ask.defaultOption}`
        : "sigue sin respuesta; decide con tu recomendación si es reversible, o vuelve a preguntar";
      await this.deliverAsk(paseo, ask, `[Buzón] ${ask.id} venció sin respuesta; ${outcome}.`);
    }
  }

  private async deliverAsk(paseo: PaseoApi, ask: Ask, text: string) {
    const state = await this.state();
    const captain = ask.captainId ? state.captain(ask.captainId) : null;
    if (!captain?.agentId) return;
    const question = `Pregunta: ${ask.question}`;
    await this.tell(paseo, captain, `${text}\n${question}`);
  }

  // Writes to a Capitán as a tail note. A message from the plugin would interrupt a running turn
  // by default; queueing lets the Capitán finish what it is doing first.
  async tell(paseo: PaseoApi, captain: Captain, text: string) {
    if (!captain.agentId) throw new CrewError(`${captain.id} no tiene agente`);
    await paseo.agents.ref(captain.agentId).send(text, { activeTurnBehavior: "queue" });
  }

  // Marineros

  async enlistMarinero(input: {
    agentId: string;
    captain: Captain;
    ticketId: string | null;
    title: string | null;
    serverId?: string | null;
  }): Promise<Marinero> {
    const state = await this.state();
    const existing = state.marinero(input.agentId);
    if (existing) return existing;
    const layout = await this.layout();
    const run = input.ticketId ?? "sin-ticket";
    const bodegaDir = path.join(layout.bodega, run, input.agentId);
    await mkdir(bodegaDir, { recursive: true });
    return state.insertMarinero({
      agentId: input.agentId,
      captainId: input.captain?.id ?? null,
      ticketId: input.ticketId,
      title: input.title,
      bodegaDir,
      serverId: input.serverId ?? null,
    });
  }

  async report(input: {
    marinero: Marinero;
    ticketId: string | null;
    status: MarineroStatus;
    summary: string;
    branch: string | null;
    evidence: string[];
  }) {
    // A station Marinero's evidence lives on the estación or in GitHub, so only the paths of a
    // local Marinero can be checked here.
    const missing = input.marinero.serverId
      ? []
      : input.evidence.filter((item) => !existsSync(item));
    if (missing.length > 0) {
      throw new CrewError(
        `Esta evidencia no existe: ${missing.join(", ")}. Guárdala primero en ${input.marinero.bodegaDir}.`,
      );
    }
    const state = await this.state();
    state.updateMarinero(input.marinero.agentId, {
      status: input.status,
      ticketId: input.ticketId ?? undefined,
      summary: input.summary,
      branch: input.branch ?? undefined,
      evidence: input.evidence,
    });
    await writeFile(
      path.join(input.marinero.bodegaDir, "report.json"),
      `${JSON.stringify(
        {
          status: input.status,
          summary: input.summary,
          branch: input.branch,
          evidence: input.evidence,
          station: input.marinero.serverId,
          at: new Date().toISOString(),
        },
        null,
        2,
      )}\n`,
    );
  }

  // Bitácora

  async writeCaptainFile(captain: Captain, file: "plan" | "rules" | "digest", content: string) {
    const layout = await this.layout();
    const relative =
      file === "digest"
        ? `domains/${captain.domain}/digest.md`
        : `captains/${captain.id}/${file}.md`;
    const head = await commitFiles(
      layout.bitacora,
      [{ relative, content: content.endsWith("\n") ? content : `${content}\n` }],
      `${captain.id}: actualiza ${relative}`,
    );
    return { relative, head };
  }

  // v1 is frozen freely. A later version only comes from an approved amendment ask, and it is
  // exactly the body Miguel approved.
  async freezeContract(input: {
    captain: Captain;
    ticketId: string;
    body: ContractBody;
    amendment: { ask: Ask; reason: string } | null;
  }) {
    const layout = await this.layout();
    const previous = await latestContract(layout.bitacora, input.ticketId);
    if (previous && !input.amendment) {
      throw new CrewError(
        `El contrato v${previous.version} de ${input.ticketId} ya está congelado. Para cambiarlo usa contract_propose: Miguel aprueba la versión nueva en el Buzón.`,
      );
    }
    const version = (previous?.version ?? 0) + 1;
    const contract: Contract = {
      ticket: input.ticketId,
      version,
      captain: input.captain.id,
      ...input.body,
      amendments: [
        ...(previous?.amendments ?? []),
        ...(input.amendment
          ? [
              {
                from: version - 1,
                to: version,
                ask: input.amendment.ask.id,
                reason: input.amendment.reason,
              },
            ]
          : []),
      ],
    };
    const relative = `contracts/${input.ticketId}/contract.v${version}.json`;
    const head = await commitFiles(
      layout.bitacora,
      [{ relative, content: `${JSON.stringify(contract, null, 2)}\n` }],
      input.amendment
        ? `${input.captain.id}: enmienda ${relative} (aprobada en ${input.amendment.ask.id})`
        : `${input.captain.id}: congela ${relative}`,
    );
    return { relative, version, head };
  }

  async proposeContract(input: {
    captain: Captain;
    ticketId: string;
    body: ContractBody;
    reason: string;
  }) {
    const layout = await this.layout();
    const state = await this.state();
    const current = await latestContract(layout.bitacora, input.ticketId);
    if (!current) throw new CrewError(`${input.ticketId} no tiene contrato: congela la v1`);
    if (state.pendingAsk(input.ticketId, "contrato")) {
      throw new CrewError(`Ya hay una enmienda de ${input.ticketId} esperando a Miguel`);
    }
    const diff = diffContracts(current, input.body);
    if (diff.length === 0) throw new CrewError("La propuesta es igual al contrato vigente");
    return this.openAsk({
      captain: input.captain,
      ticketId: input.ticketId,
      kind: "contrato",
      question: `¿Apruebas el contrato v${current.version + 1} de ${input.ticketId}?`,
      context: `${input.reason}\n\nCambios sobre v${current.version}:\n${diff.join("\n")}`,
      options: [CONTRACT_YES, CONTRACT_NO],
      recommendation: null,
      defaultOption: null,
      urgent: false,
      expiresInMinutes: null,
      proposal: { body: input.body, reason: input.reason },
    });
  }

  // Flujo B

  // Commits the spike's RFC to the Bitácora and asks Miguel to pick an option.
  async submitRfc(input: { captain: Captain; ticket: Ticket; rfc: Rfc }) {
    const { captain, ticket, rfc } = input;
    const state = await this.state();
    const layout = await this.layout();
    if (ticket.kind !== "spike") throw new CrewError(`${ticket.id} no es un spike`);
    if (state.pendingAsk(ticket.id, "rfc")) {
      throw new CrewError(`El RFC de ${ticket.id} ya espera la decisión de Miguel`);
    }
    const names = rfc.options.map((option) => option.name);
    if (new Set(names).size !== names.length) throw new CrewError("Las opciones repiten nombre");
    if (names.includes(RFC_NONE)) throw new CrewError(`"${RFC_NONE}" está reservado`);
    if (!names.includes(rfc.recommendation)) {
      throw new CrewError("La recomendación debe ser el nombre de una opción");
    }
    const ids = rfc.options.flatMap((option) => option.tickets.map((proposed) => proposed.id));
    const taken = ids.filter((id) => state.ticket(id));
    if (taken.length > 0) throw new CrewError(`Ya existen tickets con id ${taken.join(", ")}`);
    const relative = rfcPath(ticket.id);
    const head = await commitFiles(
      layout.bitacora,
      [{ relative, content: rfcMarkdown(ticket.id, captain.id, rfc) }],
      `${captain.id}: RFC de ${ticket.id}`,
    );
    state.updateTicket(ticket.id, { status: "verificando", summary: `RFC en ${relative}` });
    const ask = await this.openAsk({
      captain,
      ticketId: ticket.id,
      kind: "rfc",
      question: `¿Qué opción del RFC de ${ticket.id} ejecuto?`,
      context: [
        rfc.title,
        ...rfc.options.map(
          (option) =>
            `${option.name}: ${option.summary} (${option.tickets.length} ticket${option.tickets.length === 1 ? "" : "s"})`,
        ),
        `RFC completo: ${path.join(layout.bitacora, relative)}`,
      ].join("\n\n"),
      options: [...names, RFC_NONE],
      recommendation: rfc.recommendation,
      defaultOption: null,
      urgent: false,
      expiresInMinutes: null,
      proposal: rfc,
    });
    return { ask, relative, head };
  }

  private async decideRfc(paseo: PaseoApi, ask: Ask, answer: string) {
    const state = await this.state();
    const layout = await this.layout();
    const rfc = ask.proposal as Rfc;
    const ticket = ask.ticketId ? state.ticket(ask.ticketId) : null;
    const captain = ask.captainId ? state.captain(ask.captainId) : null;
    if (!ticket || !captain) throw new CrewError("El RFC perdió su ticket o su Capitán");
    const option = rfc.options.find((candidate) => candidate.name === answer);
    if (!option) {
      const discard = answer === RFC_NONE;
      state.updateTicket(ticket.id, { status: discard ? "descartado" : "planificando" });
      if (discard) await this.ticketEnded(paseo, ticket.id);
      await this.deliverAsk(
        paseo,
        ask,
        discard
          ? `[Buzón] Miguel no eligió ninguna opción del RFC de ${ticket.id}. El spike queda descartado. ${CLOSE_HINT}`
          : `[Buzón] Miguel respondió al RFC de ${ticket.id}: ${answer}. Ajusta el RFC y vuelve a entregarlo con rfc_submit.`,
      );
      return;
    }
    const relative = rfcPath(ticket.id);
    const document = path.join(layout.bitacora, relative);
    await commitFiles(
      layout.bitacora,
      [
        {
          relative,
          content: `${rfcMarkdown(ticket.id, captain.id, rfc)}\n## Decisión\n\nSe eligió **${option.name}** en el Buzón (${ask.id}).\n`,
        },
      ],
      `${captain.id}: RFC de ${ticket.id} aprobado (${option.name}, ${ask.id})`,
    );
    state.updateTicket(ticket.id, { status: "hecho", summary: `RFC aprobado: ${option.name}` });
    await this.ticketEnded(paseo, ticket.id);
    await this.deliverAsk(
      paseo,
      ask,
      `[Buzón] Miguel aprobó la opción ${option.name} del RFC de ${ticket.id}. Te llegan sus tickets: ${option.tickets.map((proposed) => proposed.id).join(", ")}. El RFC aprobado (${document}) es su entrada: congela cada contrato a partir de él. El spike queda hecho. ${CLOSE_HINT}`,
    );
    for (const proposed of option.tickets) {
      await this.createTicket(paseo, {
        captainId: captain.id,
        labels: [],
        id: proposed.id,
        title: proposed.title,
        body: `${proposed.body}\n\nViene del RFC aprobado de ${ticket.id} (opción ${option.name}): ${document}`,
        idempotencyKey: `rfc:${ticket.id}:${proposed.id}`,
        source: `rfc:${ticket.id}`,
      });
    }
  }

  // Usage

  // Records a turn of any harness agent. Capitanes and Marineros are known rows; the Inspector and
  // the Práctico carry their role, and the Inspector its Capitán, in the agent's metadata.
  async recordTurn(paseo: PaseoApi, agentId: string, metadata: Record<string, unknown> = {}) {
    const state = await this.state();
    const captain = state.captainByAgent(agentId);
    const marinero = captain ? null : state.marinero(agentId);
    const tagged = (metadata.captains ?? {}) as { role?: string; captain?: string };
    const role = turnRole(captain, marinero, tagged.role);
    if (!role) return;
    const ref = paseo.agents.ref(agentId);
    await ref.refresh();
    const usage = ref.lastUsage;
    state.recordTurn({
      agentId,
      role,
      captainId: captain?.id ?? marinero?.captainId ?? tagged.captain ?? null,
      inputTokens: (usage?.inputTokens ?? 0) + (usage?.cachedInputTokens ?? 0),
      outputTokens: usage?.outputTokens ?? 0,
      totalCostUsd: usage?.totalCostUsd ?? null,
    });
  }
}
