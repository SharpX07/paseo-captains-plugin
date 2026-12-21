// Adaptado de paseo-bots (MIT): client/chat/composer/logic.ts (contextUsage and the meter helpers)

export interface ContextUsage {
  percent: number;
  used: number;
  max: number;
  costUsd: number | null;
}

interface UsageFields {
  contextWindowMaxTokens?: number | null;
  contextWindowUsedTokens?: number | null;
  totalCostUsd?: number | null;
}

/** Paseo's context-window-meter: only valid numbers produce a reading. */
export function contextUsage(usage: UsageFields | null | undefined): ContextUsage | null {
  const max = usage?.contextWindowMaxTokens;
  const used = usage?.contextWindowUsedTokens;
  if (typeof max !== "number" || typeof used !== "number") return null;
  if (!Number.isFinite(max) || max <= 0 || !Number.isFinite(used) || used < 0) return null;
  const cost = usage?.totalCostUsd;
  return {
    percent: (used / max) * 100,
    used,
    max,
    costUsd: typeof cost === "number" ? cost : null,
  };
}

/** Paseo's meter colours: danger above 90 %, warning from 70 %, muted otherwise. */
export function meterTone(percent: number): "danger" | "warning" | "normal" {
  const clamped = Math.max(0, Math.min(100, percent));
  if (clamped > 90) return "danger";
  if (clamped >= 70) return "warning";
  return "normal";
}

export function formatTokenCount(value: number): string {
  if (value >= 1_000_000) return `${Math.round(value / 1_000_000)}m`;
  if (value >= 1_000) return `${Math.round(value / 1_000)}k`;
  return Math.round(value).toString();
}

export function formatSessionCost(value: number): string | null {
  if (!Number.isFinite(value) || value <= 0) return null;
  return value < 0.01 ? `US$${value.toFixed(4)}` : `US$${value.toFixed(2)}`;
}

/** The lines the meter shows when opened: percent, tokens and, when known, the session cost. */
export function meterLines(usage: ContextUsage): string[] {
  const cost = usage.costUsd === null ? null : formatSessionCost(usage.costUsd);
  return [
    `${Math.round(usage.percent)} % del contexto usado`,
    `${formatTokenCount(usage.used)} de ${formatTokenCount(usage.max)} tokens`,
    ...(cost ? [`Costo de la sesión: ${cost}`] : []),
  ];
}

/**
 * The ring is two half-rings clipped to the right and left halves (plugins have no SVG). Each is
 * a circle with its top and right borders coloured; these rotations, in degrees, sweep `percent`
 * clockwise from twelve o'clock.
 */
export function ringRotations(percent: number): { right: number; left: number | null } {
  const p = Math.max(0, Math.min(100, percent)) / 100;
  return { right: 225 + 360 * Math.min(p, 0.5), left: p > 0.5 ? 360 * p - 135 : null };
}
