import { readFileSync, statfsSync } from "node:fs";
import { freemem } from "node:os";
import type { CaptainsSettings } from "../shared/settings";
import type { State } from "./state";

// The Capitanía decides, in code, whether a new Marinero may start. A refusal fails the
// create_agent call, so the Capitán sees the reason and can ask Miguel for more budget.

export function startOfToday(): string {
  const day = new Date();
  day.setHours(0, 0, 0, 0);
  return day.toISOString();
}

export interface Admission {
  ok: boolean;
  reason?: string;
  // True when the refusal is about money or tokens, which only Miguel can raise.
  budget?: boolean;
}

function spent(state: State, mode: CaptainsSettings["budget"]["mode"], captainId?: string) {
  const since = startOfToday();
  if (mode === "runs") return state.marinerosCreatedSince(since, captainId);
  const rows = state
    .usageSince(since)
    .filter((row) => captainId === undefined || row.captainId === captainId);
  if (mode === "usd") return rows.reduce((sum, row) => sum + row.costUsd, 0);
  return rows.reduce((sum, row) => sum + row.inputTokens + row.outputTokens, 0);
}

const UNITS = { tokens: "tokens", usd: "US$", runs: "Marineros" } as const;

export function admitModel(settings: CaptainsSettings, model: string | undefined): Admission {
  const allowed = settings.budget.allowedModels;
  if (allowed.length === 0 || (model && allowed.includes(model))) return { ok: true };
  return {
    ok: false,
    reason: `El modelo ${model ?? "(sin modelo)"} no está permitido para Marineros. Permitidos: ${allowed.join(", ")}.`,
  };
}

export interface Resources {
  freeMemoryMb: number;
  freeDiskGb: number;
}

// MemAvailable counts reclaimable cache; os.freemem may not, and would refuse on a busy but healthy
// host.
export function hostResources(root: string): Resources {
  let available = freemem();
  try {
    const match = /^MemAvailable:\s+(\d+) kB$/m.exec(readFileSync("/proc/meminfo", "utf8"));
    if (match) available = Number(match[1]) * 1024;
  } catch {
    // Not Linux: keep os.freemem.
  }
  const disk = statfsSync(root);
  return {
    freeMemoryMb: Math.round(available / 1024 / 1024),
    freeDiskGb: Math.round(((disk.bavail * disk.bsize) / 1024 ** 3) * 10) / 10,
  };
}

export function admitMarinero(
  state: State,
  settings: CaptainsSettings,
  captainId: string,
  resources: Resources,
) {
  const { mode, perCaptainPerDay, perDay, maxConcurrentAgents, minFreeMemoryMb, minFreeDiskGb } =
    settings.budget;
  if (resources.freeMemoryMb < minFreeMemoryMb) {
    return {
      ok: false,
      reason: `Quedan ${resources.freeMemoryMb} MB de memoria libre y cada Marinero debe dejar al menos ${minFreeMemoryMb}. Espera a que termine alguno o archiva Marineros que ya no uses.`,
    } satisfies Admission;
  }
  if (resources.freeDiskGb < minFreeDiskGb) {
    return {
      ok: false,
      reason: `Quedan ${resources.freeDiskGb} GB de disco libre y el mínimo es ${minFreeDiskGb}. Archiva worktrees que ya no uses.`,
    } satisfies Admission;
  }
  const unit = UNITS[mode];
  const busy = state.busyMarineros();
  // Capitanes count against the limit too: each one holds a runtime.
  const captains = state.captains().length;
  if (busy + captains >= maxConcurrentAgents) {
    return {
      ok: false,
      reason: `Hay ${busy} Marineros trabajando y ${captains} Capitanes; el límite es ${maxConcurrentAgents} agentes a la vez. Espera a que alguno termine o reutiliza uno que ya terminó.`,
    } satisfies Admission;
  }
  if (perCaptainPerDay !== null) {
    const used = spent(state, mode, captainId);
    if (used >= perCaptainPerDay) {
      return {
        ok: false,
        budget: true,
        reason: `${captainId} ya usó ${round(used)} ${unit} hoy; su límite es ${perCaptainPerDay}.`,
      } satisfies Admission;
    }
  }
  if (perDay !== null) {
    const used = spent(state, mode);
    if (used >= perDay) {
      return {
        ok: false,
        budget: true,
        reason: `El harness ya usó ${round(used)} ${unit} hoy; el límite diario es ${perDay}.`,
      } satisfies Admission;
    }
  }
  return { ok: true } satisfies Admission;
}

function round(value: number) {
  return Math.round(value * 100) / 100;
}
