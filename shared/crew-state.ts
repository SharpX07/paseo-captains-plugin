// What each Marinero is doing now, for the side panel and the crew track. Pure, so it is tested.

export type CrewTone = "neutral" | "accent" | "success" | "warning" | "danger";

// The fields the state reads, from captainCrewRpc's rows.
export interface CrewMemberLike {
  status: string;
  serverId?: string | null;
  archivedAt?: string | null;
  live: { status: string; permissions: number } | null;
}

export interface LiveState {
  label: string;
  tone: CrewTone;
  active: boolean;
  /** The group it counts in on the crew track, most urgent first. */
  bucket: "permiso" | "error" | "trabajando" | "espera";
}

// Paseo's live view wins; the harness record fills in otherwise.
export function liveState(marinero: CrewMemberLike): LiveState {
  if (marinero.archivedAt) {
    return { label: "Archivado", tone: "neutral", active: false, bucket: "espera" };
  }
  const live = marinero.live;
  if (!live) {
    if (marinero.serverId) {
      const working = marinero.status === "trabajando";
      return working
        ? { label: "Trabajando en estación", tone: "accent", active: true, bucket: "trabajando" }
        : { label: "En estación", tone: "neutral", active: false, bucket: "espera" };
    }
    return { label: "Paseo no lo encuentra", tone: "warning", active: false, bucket: "error" };
  }
  if (live.permissions > 0) {
    return { label: "Pide permiso", tone: "warning", active: true, bucket: "permiso" };
  }
  switch (live.status) {
    case "running":
      return { label: "Trabajando", tone: "accent", active: true, bucket: "trabajando" };
    case "initializing":
      return { label: "Arrancando", tone: "accent", active: true, bucket: "trabajando" };
    case "error":
      return { label: "Con error", tone: "danger", active: false, bucket: "error" };
    case "closed":
      return { label: "Cerrado", tone: "neutral", active: false, bucket: "espera" };
    default:
      return { label: "En espera", tone: "neutral", active: false, bucket: "espera" };
  }
}

const BUCKET_ORDER = ["permiso", "error", "trabajando", "espera"] as const;
const BUCKET_LABELS: Record<LiveState["bucket"], [string, string]> = {
  permiso: ["pide permiso", "piden permiso"],
  error: ["con error", "con error"],
  trabajando: ["trabajando", "trabajando"],
  espera: ["en espera", "en espera"],
};

// One line for the collapsed track: "3 Marineros · 1 pide permiso · 2 trabajando".
export function crewSummary(marineros: readonly CrewMemberLike[]): string {
  const counts = new Map<LiveState["bucket"], number>();
  for (const marinero of marineros) {
    const { bucket } = liveState(marinero);
    counts.set(bucket, (counts.get(bucket) ?? 0) + 1);
  }
  const parts = BUCKET_ORDER.flatMap((bucket) => {
    const count = counts.get(bucket) ?? 0;
    if (count === 0) return [];
    return [`${count} ${BUCKET_LABELS[bucket][count === 1 ? 0 : 1]}`];
  });
  const total = marineros.length;
  return [`${total} ${total === 1 ? "Marinero" : "Marineros"}`, ...parts].join(" · ");
}

/** The tone of the track's dot: the most urgent bucket present. */
export function crewTone(marineros: readonly CrewMemberLike[]): CrewTone {
  const buckets = new Set(marineros.map((marinero) => liveState(marinero).bucket));
  if (buckets.has("permiso")) return "warning";
  if (buckets.has("error")) return "danger";
  return buckets.has("trabajando") ? "accent" : "neutral";
}
