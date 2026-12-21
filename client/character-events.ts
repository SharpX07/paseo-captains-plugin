import type { Overview } from "../shared/rpc";

// One-shot moves of the animated character. `intro` is also played when a chat opens for the first
// time in the session; the other four come from changes between two overview snapshots.
export type Gesture = "intro" | "bounce" | "spin" | "shake" | "surprise";

// Highest first: when one poll brings several events, the loudest plays first.
const GESTURE_ORDER: readonly Gesture[] = ["shake", "surprise", "spin", "bounce", "intro"];

type MarineroStatus = Overview["marineros"][number]["status"];

interface CaptainSnapshot {
  waitingOn: string | null;
  // Pending ask ids in the Buzón.
  asks: ReadonlySet<string>;
  // Marinero agent id to its harness status. Archived ones are left out.
  marineros: ReadonlyMap<string, MarineroStatus>;
  // Ticket id to its status and PR count.
  tickets: ReadonlyMap<string, { status: string; prs: number }>;
  // Ticket id to its latest Inspector round, as "<round>:<status>".
  inspections: ReadonlyMap<string, string>;
}

export interface OverviewSnapshot {
  captains: ReadonlyMap<string, CaptainSnapshot>;
}

export interface GestureEvent {
  captainId: string;
  gesture: Gesture;
}

// The slice of the overview the events read.
type OverviewLike = Pick<Overview, "captains" | "tickets" | "asks" | "marineros">;

export function snapshotOf(overview: OverviewLike): OverviewSnapshot {
  const captains = new Map<string, CaptainSnapshot>();
  for (const captain of overview.captains) {
    captains.set(captain.id, {
      waitingOn: captain.waitingOn ?? null,
      asks: new Set(
        overview.asks
          .filter((ask) => ask.captainId === captain.id && ask.status === "pendiente")
          .map((ask) => ask.id),
      ),
      marineros: new Map(
        overview.marineros
          .filter((item) => item.captainId === captain.id && !item.archivedAt)
          .map((item) => [item.agentId, item.status]),
      ),
      tickets: new Map(
        overview.tickets
          .filter((ticket) => ticket.captainId === captain.id)
          .map((ticket) => [ticket.id, { status: ticket.status, prs: ticket.prs.length }]),
      ),
      inspections: new Map(
        overview.tickets
          .filter((ticket) => ticket.captainId === captain.id && ticket.inspection)
          .map((ticket) => [ticket.id, `${ticket.inspection?.round}:${ticket.inspection?.status}`]),
      ),
    });
  }
  return { captains };
}

// A Marinero seen working that now is not, and how it ended. One that first shows up already ended
// is not counted: a trimmed or unarchived list would otherwise replay old news.
function marineroEnded(prev: ReadonlyMap<string, MarineroStatus>, next: CaptainSnapshot) {
  let finished = false;
  let failed = false;
  for (const [id, status] of next.marineros) {
    if (prev.get(id) !== "trabajando" || status === "trabajando") continue;
    if (status === "sin_reporte") failed = true;
    else finished = true;
  }
  return { finished, failed };
}

// The PR landed: the merger moves a ticket to "hecho" after it merged the stack.
function ticketMerged(prev: CaptainSnapshot, next: CaptainSnapshot) {
  for (const [id, ticket] of next.tickets) {
    const before = prev.tickets.get(id);
    if (!before || ticket.status !== "hecho" || ticket.prs === 0) continue;
    if (before.status === "mergeando" || before.status === "pr_abierto") return true;
  }
  return false;
}

// A new Inspector round that ended in a rejection or an error.
function inspectorFailed(prev: CaptainSnapshot, next: CaptainSnapshot) {
  for (const [id, key] of next.inspections) {
    const failed = key.endsWith(":rechazado") || key.endsWith(":error");
    if (failed && prev.inspections.get(id) !== key) return true;
  }
  return false;
}

function hasNewAsk(prev: CaptainSnapshot, next: CaptainSnapshot) {
  for (const id of next.asks) if (!prev.asks.has(id)) return true;
  return false;
}

function eventsFor(prev: CaptainSnapshot, next: CaptainSnapshot): Set<Gesture> {
  const found = new Set<Gesture>();
  const crew = marineroEnded(prev.marineros, next);
  if (crew.failed || inspectorFailed(prev, next)) found.add("shake");
  // The overview says only what the Capitán waits on, not how many requests: a second permission
  // while the first is still pending looks the same and plays nothing.
  if (hasNewAsk(prev, next) || (next.waitingOn !== null && next.waitingOn !== prev.waitingOn)) {
    found.add("surprise");
  }
  if (ticketMerged(prev, next)) found.add("spin");
  if (crew.finished) found.add("bounce");
  return found;
}

/**
 * The gestures that changed between two snapshots, one per kind per Capitán, loudest first. With no
 * previous snapshot nothing plays: the first one is the base, so old events never replay on mount.
 * A Capitán that is new since the last snapshot gets its intro.
 */
export function diffSnapshots(
  prev: OverviewSnapshot | null,
  next: OverviewSnapshot,
): GestureEvent[] {
  if (!prev) return [];
  const events: GestureEvent[] = [];
  for (const [captainId, now] of next.captains) {
    const before = prev.captains.get(captainId);
    const found = before ? eventsFor(before, now) : new Set<Gesture>(["intro"]);
    for (const gesture of GESTURE_ORDER)
      if (found.has(gesture)) events.push({ captainId, gesture });
  }
  return events;
}

interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

// Where the eyes look, -1..1 on each axis, for a pointer at (x, y) over a character in `box`.
// Same falloff the library uses for its own pointer tracking: past the box the look saturates.
export function pointerLook(box: Box, x: number, y: number) {
  const dx = x - (box.left + box.width / 2);
  const dy = y - (box.top + box.height / 2);
  const reach = Math.max(box.width * 0.8, Math.hypot(dx, dy));
  const clamp = (value: number) => Math.max(-1, Math.min(1, value));
  return { x: clamp((dx / reach) * 1.1), y: clamp((dy / reach) * 1.1) };
}
