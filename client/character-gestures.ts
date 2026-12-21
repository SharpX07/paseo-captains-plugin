import { type RefObject, useEffect } from "react";
import type { Overview } from "../shared/rpc";
import {
  diffSnapshots,
  type Gesture,
  type GestureEvent,
  type OverviewSnapshot,
  snapshotOf,
} from "./character-events";
import type { CharacterHandle } from "./web";

// Gap between two gestures from the same poll, so the second does not cut the first short.
const GESTURE_GAP_MS = 1_200;

type Listener = (gesture: Gesture) => void;

// Session-wide: every avatar on screen reads the same overview, and the last snapshot has to
// outlive any one screen. Otherwise opening a chat would take a fresh base and miss what came
// while it was closed, or replay what was already shown.
let lastSnapshot: OverviewSnapshot | null = null;
const listeners = new Map<string, Set<Listener>>();
// Capitanes whose intro already played in this session.
const introduced = new Set<string>();

function emit(event: GestureEvent, delayMs: number) {
  const deliver = () => {
    for (const listener of listeners.get(event.captainId) ?? []) listener(event.gesture);
  };
  if (delayMs === 0) deliver();
  else setTimeout(deliver, delayMs);
}

/** Feeds one overview poll. The first one is the base: it plays nothing. */
export function publishOverview(
  overview: Pick<Overview, "captains" | "tickets" | "asks" | "marineros">,
) {
  const next = snapshotOf(overview);
  const events = diffSnapshots(lastSnapshot, next);
  lastSnapshot = next;
  const played = new Map<string, number>();
  for (const event of events) {
    if (event.gesture === "intro") introduced.add(event.captainId);
    const turn = played.get(event.captainId) ?? 0;
    played.set(event.captainId, turn + 1);
    emit(event, turn * GESTURE_GAP_MS);
  }
}

/** Publishes the overview from a screen that has it. Safe from several screens at once. */
export function usePublishGestures(overview: Parameters<typeof publishOverview>[0] | undefined) {
  useEffect(() => {
    if (overview) publishOverview(overview);
  }, [overview]);
}

/**
 * Plays the gestures of one Capitán on a mounted character. With `introOnOpen`, the first avatar
 * of the session to open for that Capitán also plays its intro.
 */
export function useCaptainGestures(
  handle: RefObject<CharacterHandle | null>,
  captainId: string | undefined,
  introOnOpen: boolean,
) {
  useEffect(() => {
    if (!captainId) return;
    if (introOnOpen && !introduced.has(captainId)) {
      introduced.add(captainId);
      handle.current?.play("intro");
    }
    const listener: Listener = (gesture) => handle.current?.play(gesture);
    const set = listeners.get(captainId) ?? new Set<Listener>();
    set.add(listener);
    listeners.set(captainId, set);
    return () => {
      set.delete(listener);
      if (set.size === 0) listeners.delete(captainId);
    };
  }, [handle, captainId, introOnOpen]);
}
