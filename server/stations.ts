import { writeFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { FLEET_KEY, serverIdAllowed, stationFleetError } from "../shared/fleet";
import { admitMarinero, admitModel } from "./capitania";
import type { Crew, PaseoApi } from "./crew";
import { extractJson } from "./json";
import { ensureStationProfile, providerFor, resolveUnattendedMode } from "./profiles";
import { stationMarineroPrompt } from "./prompts";
import type { Captain, Marinero, MarineroStatus, VigiaKind } from "./state";
import { VIGIA_LABELS } from "./vigia";

// An estación is a host connected to this daemon (`paseo host add`) whose registration carries the
// metadata captains.station=true. It runs Marineros only. The estación runs none of this plugin's
// hooks or tools, so the plugin here does their work: it patches the Marinero profile there,
// creates the Marinero with its rules in the first message, watches its turns through the routed
// API, and turns the block that ends each turn into the same report a local Marinero files.
export const STATION_FLAG = "captains.station";
// Where the estación keeps its clones: <root>/<repo folder name>. Without it, the repo must be
// given as the clone's path on the estación.
const ROOT_KEY = "captains.root";
const MAX_KEY = "captains.maxMarineros";
const DEFAULT_MAX = 4;

// The live watch gives up after this; the sweep keeps checking longer turns.
const FINISH_WAIT_MS = 6 * 60 * 60_000;
// Right after a send the agent can still read idle with the previous turn's answer.
const START_GRACE_MS = 30_000;
const SUMMARY_CHARS = 600;

export interface Station {
  serverId: string;
  label: string;
  root: string | null;
  // The fleet the registration declares (captains.fleet), if any.
  fleet: string | null;
  maxMarineros: number;
  busy: number;
}

const reportSchema = z.object({
  status: z.enum(["done", "blocked", "change_request"]),
  summary: z.string().min(1),
  branch: z.string().nullish(),
  evidence: z.array(z.string()).default([]),
});

const STATUS_OF: Record<z.infer<typeof reportSchema>["status"], MarineroStatus & VigiaKind> = {
  done: "hecho",
  blocked: "bloqueado",
  change_request: "cambio_contrato",
};

type Finish = Awaited<ReturnType<ReturnType<PaseoApi["agents"]["ref"]>["waitForFinish"]>>;

function positiveInt(value: string | undefined): number | null {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

// The last fenced json block of the answer, or else its outermost object.
export function parseStationReport(text: string) {
  const fences = [...text.matchAll(/```json\s*([\s\S]*?)```/g)];
  const raw = fences.length > 0 ? JSON.parse(fences.at(-1)![1]) : extractJson(text);
  return reportSchema.parse(raw);
}

// The folder of `repo` on an estación. The Capitán names the repo of each Marinero: owner/repo, or
// the clone's path. With the estación's root, the clone is <root>/<repo folder name>.
export function stationCwd(root: string | null, repo: string): string {
  const trimmed = repo.trim().replace(/\/+$/, "");
  if (root) return path.posix.join(root, path.posix.basename(trimmed));
  if (path.posix.isAbsolute(trimmed)) return trimmed;
  throw new Error(
    `La estación no tiene ${ROOT_KEY}: pasa en repo la ruta absoluta del clon en la estación, no ${repo}`,
  );
}

// A station Marinero's turn is the work the plugin last sent it: startStationTurn stamps turn_at.
export function stationTurnKey(marinero: Marinero): string {
  return `station:${marinero.turnAt ?? marinero.createdAt}`;
}

export class Stations {
  // Routed APIs belong to the SDK scope that opened them.
  private readonly apis = new WeakMap<PaseoApi, Map<string, Promise<PaseoApi>>>();
  private readonly profiled = new Map<string, string>();
  private readonly watching = new Set<string>();
  private readonly concluding = new Set<string>();

  constructor(private readonly crew: Crew) {}

  // With a fleet name set, only that fleet's stations unless `everyone` asks for all of them.
  async list(paseo: PaseoApi, everyone = false): Promise<Station[]> {
    const directory = await paseo.hosts.list();
    const state = await this.crew.state();
    const fleet = (await this.crew.settings()).fleet.name;
    return directory.hosts.flatMap((host) => {
      if (!host.enabled || host.status !== "online" || !host.serverId) return [];
      if (host.metadata[STATION_FLAG] !== "true") return [];
      if (!everyone && fleet && host.metadata[FLEET_KEY] !== fleet) return [];
      return [
        {
          serverId: host.serverId,
          label: host.label ?? host.serverId,
          root: host.metadata[ROOT_KEY] ?? null,
          fleet: host.metadata[FLEET_KEY] ?? null,
          maxMarineros: positiveInt(host.metadata[MAX_KEY]) ?? DEFAULT_MAX,
          busy: state.busyOnStation(host.serverId),
        },
      ];
    });
  }

  api(paseo: PaseoApi, serverId: string): Promise<PaseoApi> {
    let byServer = this.apis.get(paseo);
    if (!byServer) {
      byServer = new Map();
      this.apis.set(paseo, byServer);
    }
    let api = byServer.get(serverId);
    if (!api) {
      api = paseo.hosts.client(serverId);
      api.catch(() => byServer.delete(serverId));
      byServer.set(serverId, api);
    }
    return api;
  }

  async launch(
    paseo: PaseoApi,
    captain: Captain,
    input: {
      station: string | null;
      ticketId: string | null;
      repo: string;
      title: string;
      task: string;
      branch: string;
      base: string | null;
      existingBranch: boolean;
      model: string | null;
    },
  ) {
    const settings = await this.crew.settings();
    const state = await this.crew.state();
    const station = await this.pick(paseo, input.station, settings.fleet.name);
    const cwd = stationCwd(station.root, input.repo);
    const model = input.model ?? settings.roles.marinero.model;
    const modelAdmission = admitModel(settings, model);
    if (!modelAdmission.ok) throw new Error(modelAdmission.reason);
    if (station.busy >= station.maxMarineros) {
      throw new Error(
        `La estación ${station.label} tiene ${station.busy} Marineros trabajando y su límite es ${station.maxMarineros}. Usa otra estación o espera.`,
      );
    }
    const admission = admitMarinero(state, settings, captain.id, null);
    if (!admission.ok) {
      if (admission.budget) this.crew.notifyBudget(captain, admission.reason ?? "");
      throw new Error(`Capitanía: ${admission.reason}`);
    }
    const api = await this.api(paseo, station.serverId);
    const key = JSON.stringify(settings.roles.marinero);
    if (this.profiled.get(station.serverId) !== key) {
      await ensureStationProfile(api, settings);
      this.profiled.set(station.serverId, key);
    }
    const mode = await resolveUnattendedMode(api, settings.roles.marinero.provider);
    const agent = await api.agents.create({
      config: {
        provider: providerFor(settings, "marinero", model),
        ...(mode ? { modeId: mode } : {}),
      },
      cwd,
      worktree: input.existingBranch
        ? { mode: "checkout-branch", branch: input.branch }
        : {
            mode: "branch-off",
            newBranch: input.branch,
            ...(input.base ? { base: input.base } : {}),
          },
      title: input.title,
      prompt: stationMarineroPrompt({
        captainId: captain.id,
        ticketId: input.ticketId,
        task: input.task,
      }),
      labels: {
        "captains.role": "marinero",
        "captains.captain": captain.id,
        ...(input.ticketId ? { "captains.ticket": input.ticketId } : {}),
      },
      metadata: { captains: { role: "marinero", captain: captain.id, ticket: input.ticketId } },
    });
    const marinero = await this.crew.enlistMarinero({
      agentId: agent.id,
      captain,
      ticketId: input.ticketId,
      title: input.title,
      serverId: station.serverId,
    });
    this.watch(paseo, marinero.agentId);
    return { marinero, station, cwd: agent.cwd };
  }

  // A Capitán's correction or new task for one of its station Marineros.
  async send(paseo: PaseoApi, captain: Captain, agentId: string, text: string, ticketId?: string) {
    const state = await this.crew.state();
    const marinero = state.marinero(agentId);
    if (!marinero?.serverId) throw new Error(`${agentId} no es un Marinero de una estación`);
    if (marinero.captainId !== captain.id) throw new Error(`${agentId} no es tu Marinero`);
    if (marinero.archivedAt) throw new Error(`${agentId} está archivado`);
    const stations = await this.list(paseo);
    if (
      !serverIdAllowed(
        marinero.serverId,
        stations.map((item) => item.serverId),
      )
    ) {
      throw new Error(`La estación de ${agentId} ya no es de esta flota`);
    }
    const api = await this.api(paseo, marinero.serverId);
    state.startStationTurn(agentId, ticketId);
    await api.agents.ref(agentId).send(text, { activeTurnBehavior: "queue" });
    this.watch(paseo, agentId);
  }

  // The timer's pass: catches turns the live watch missed, for example across a plugin reload.
  async sweep(paseo: PaseoApi) {
    const state = await this.crew.state();
    for (const marinero of state.stationMarinerosWorking()) {
      if (this.watching.has(marinero.agentId)) continue;
      await this.conclude(paseo, marinero.agentId, null).catch((error: unknown) =>
        console.error(`[captains] estación: ${marinero.agentId} no se pudo revisar`, error),
      );
    }
  }

  private watch(paseo: PaseoApi, agentId: string) {
    if (this.watching.has(agentId)) return;
    this.watching.add(agentId);
    void (async () => {
      try {
        const marinero = (await this.crew.state()).marinero(agentId);
        if (!marinero?.serverId) return;
        const api = await this.api(paseo, marinero.serverId);
        for (let attempt = 0; attempt < 5; attempt += 1) {
          const result = await api.agents.ref(agentId).waitForFinish(FINISH_WAIT_MS);
          if (result.status === "timeout") return;
          const outcome = await this.conclude(paseo, agentId, result);
          if (outcome !== "not_started") return;
          await new Promise((resolve) => setTimeout(resolve, 5_000));
        }
      } catch (error) {
        console.error(`[captains] estación: la vigilancia de ${agentId} falló`, error);
      } finally {
        this.watching.delete(agentId);
      }
    })();
  }

  private async conclude(
    paseo: PaseoApi,
    agentId: string,
    result: Finish | null,
  ): Promise<"done" | "running" | "not_started"> {
    // An early "done" still records the turn: a Marinero that already reported is no longer
    // trabajando, and its turn's tokens were lost. Every path keys the row by the station turn, so
    // two conclusions of the same turn record it once.
    if (this.concluding.has(agentId)) {
      await this.recordOnly(paseo, agentId);
      return "done";
    }
    this.concluding.add(agentId);
    try {
      const state = await this.crew.state();
      const marinero = state.marinero(agentId);
      if (!marinero?.serverId) return "done";
      if (marinero.status !== "trabajando") {
        await this.recordOnly(paseo, agentId);
        return "done";
      }
      const api = await this.api(paseo, marinero.serverId);
      const ref = api.agents.ref(agentId);
      const snapshot = result?.final ?? (await ref.refresh())?.agent ?? null;
      if (!snapshot) return "running";
      if (snapshot.status === "running" || snapshot.status === "initializing") return "running";
      const turnAt = Date.parse(marinero.turnAt ?? marinero.createdAt);
      const lastUser = snapshot.lastUserMessageAt ? Date.parse(snapshot.lastUserMessageAt) : null;
      if (lastUser !== null ? lastUser < turnAt - 1_000 : Date.now() - turnAt < START_GRACE_MS) {
        return "not_started";
      }
      const finished = result ?? (await ref.waitForFinish(5_000));
      const text = finished.lastMessage ?? "";
      await this.crew.recordTurn(api, agentId, snapshot.metadata ?? {}, stationTurnKey(marinero));
      await writeFile(
        path.join(marinero.bodegaDir, `turno-${new Date().toISOString().replace(/[:.]/g, "-")}.md`),
        `# Último mensaje del Marinero (estación ${marinero.serverId})\n\nEstado del agente: ${snapshot.status}\n\n${text}\n`,
      ).catch((error: unknown) =>
        console.error("[captains] estación: no se guardó el turno", error),
      );

      const { kind, details } = await this.file(marinero, snapshot.status, finished, text);
      await this.deliver(paseo, marinero, kind, details);
      return "done";
    } finally {
      this.concluding.delete(agentId);
    }
  }

  private async recordOnly(paseo: PaseoApi, agentId: string) {
    try {
      const marinero = (await this.crew.state()).marinero(agentId);
      if (!marinero?.serverId) return;
      const api = await this.api(paseo, marinero.serverId);
      const snapshot = (await api.agents.ref(agentId).refresh())?.agent ?? null;
      if (!snapshot || snapshot.status === "running" || snapshot.status === "initializing") return;
      await this.crew.recordTurn(api, agentId, snapshot.metadata ?? {}, stationTurnKey(marinero));
    } catch (error) {
      console.error(`[captains] estación: no se registró el turno de ${agentId}`, error);
    }
  }

  // Turns the end of a station Marinero's turn into its report and the notice its Capitán gets.
  private async file(
    marinero: Marinero,
    agentStatus: string,
    finished: { status: string; error: string | null },
    text: string,
  ): Promise<{ kind: VigiaKind; details: string }> {
    const state = await this.crew.state();
    if (finished.status === "permission") {
      state.updateMarinero(marinero.agentId, { status: "sin_reporte" });
      return { kind: "permiso", details: "su agente en la estación espera un permiso" };
    }
    if (agentStatus === "error" || finished.status === "error") {
      state.updateMarinero(marinero.agentId, { status: "sin_reporte" });
      return {
        kind: "fallo",
        details: finished.error ?? `su agente quedó en estado ${agentStatus}`,
      };
    }
    let report: z.infer<typeof reportSchema> | null = null;
    try {
      report = parseStationReport(text);
    } catch {
      report = null;
    }
    if (!report || (report.status === "done" && report.evidence.length === 0)) {
      const why = report ? "reportó done sin evidencia" : "terminó sin el bloque de reporte";
      state.updateMarinero(marinero.agentId, {
        status: "sin_reporte",
        summary: text.slice(0, SUMMARY_CHARS) || why,
      });
      return { kind: "sin_reporte", details: `${why}. Último mensaje en ${marinero.bodegaDir}` };
    }
    const status = STATUS_OF[report.status];
    await this.crew.report({
      marinero,
      ticketId: null,
      status,
      summary: report.summary,
      branch: report.branch ?? null,
      evidence: report.evidence,
    });
    const details = [
      report.summary,
      report.branch ? `rama ${report.branch}` : null,
      report.evidence.length > 0 ? `evidencia: ${report.evidence.join(", ")}` : null,
    ].filter(Boolean);
    return { kind: status, details: details.join("; ") };
  }

  // Under the Vigía the notice joins the batch. In native mode nothing else would wake the
  // Capitán, because the Marinero is not its Paseo subagent, so the plugin writes to it.
  private async deliver(paseo: PaseoApi, marinero: Marinero, kind: VigiaKind, details: string) {
    const vigia = this.crew.vigia;
    if (await vigia.active()) {
      await vigia.observe(marinero, kind, details);
      await vigia.flush(paseo, marinero.captainId);
      return;
    }
    const captain = (await this.crew.state()).captain(marinero.captainId);
    if (!captain?.agentId) return;
    const who = `Marinero ${marinero.agentId.slice(0, 8)}${marinero.ticketId ? ` (${marinero.ticketId})` : ""}`;
    await this.crew.tell(
      paseo,
      captain,
      `[Estación] ${who} ${VIGIA_LABELS[kind]}: ${details}\nUsa inspect_marinero si necesitas más detalle.`,
    );
  }

  private async pick(
    paseo: PaseoApi,
    wanted: string | null,
    fleet: string | undefined,
  ): Promise<Station> {
    const all = await this.list(paseo, true);
    if (all.length === 0) {
      throw new Error(
        "No hay estaciones en línea. Una estación es un host conectado con metadata captains.station=true.",
      );
    }
    // With a fleet name, only that fleet's stations are candidates; naming another is an error.
    const stations = all.filter((item) => !stationFleetError(fleet, item));
    if (wanted) {
      // A label like "estacion-vm1 (microVM)" also answers to its first word.
      const name = wanted.trim().toLowerCase();
      const station = all.find(
        (item) =>
          item.serverId === wanted ||
          item.label.toLowerCase() === name ||
          item.label.toLowerCase().split(/\s+/)[0] === name,
      );
      if (!station) {
        throw new Error(
          `No hay una estación ${wanted} en línea. En línea: ${stations.map((item) => item.label).join(", ")}`,
        );
      }
      const refusal = stationFleetError(fleet, station);
      if (refusal) throw new Error(refusal);
      return station;
    }
    if (stations.length === 0) throw new Error(stationFleetError(fleet, all[0])!);
    // The one with the most room.
    return stations.sort((a, b) => b.maxMarineros - b.busy - (a.maxMarineros - a.busy))[0];
  }
}
