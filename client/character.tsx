import { Icon } from "@getpaseo/plugin/client/ui";
import { useCallback, useEffect, useMemo, useRef } from "react";
import { Platform, View } from "react-native";
import { avatarFor } from "../shared/avatar";
import type { AskView } from "../shared/rpc";
import type { Waiting } from "../shared/waiting";
import { useCaptainGestures } from "./character-gestures";
import { type CaptainOverview, pendingAsks } from "./overview";
import type { GrokBotState } from "./vendor/grokbot.js";
import GrokBot from "./vendor/grokbot.js";
import { type CharacterHandle, type CharacterOptions, mountCharacter } from "./web";

export type Mood = GrokBotState;

// What the Capitán is doing, as the character shows it. The Buzón wins: an ask is what needs Miguel.
export function captainMood(captain: CaptainOverview, asks: readonly AskView[]): Mood {
  const mine = pendingAsks(asks, captain.id);
  if (mine.some((ask) => ask.urgent)) return "alert";
  if (mine.length > 0 || captain.waitingOn) return "notify";
  switch (captain.agentStatus) {
    case "running":
      return "working";
    case "initializing":
      return "listening";
    case "error":
      return "sad";
    case "idle":
      return "idle";
    default:
      return "sleeping";
  }
}

export const MOOD_LABELS: Record<Mood, string> = {
  idle: "En espera",
  typing: "Escribiendo",
  working: "Trabajando",
  done: "Terminó",
  alert: "Urgente en el Buzón",
  notify: "Te espera en el Buzón",
  sleeping: "Sin agente",
  sad: "Con error",
  listening: "Arrancando",
};

// What a Capitán that waits on Miguel says. A pending request keeps the agent "running", so these
// replace "Trabajando": the Capitán is stopped until he answers.
const WAITING_LABELS = {
  permission: "Pide permiso",
  question: "Te pregunta algo",
} as const;

export interface Look {
  shape: string;
  color: string;
  state: Mood;
  waiting: Waiting | null;
}

export function lookFor(captain: CaptainOverview, asks: readonly AskView[]): Look {
  return {
    ...avatarFor(captain),
    state: captainMood(captain, asks),
    waiting: captain.waitingOn ?? null,
  };
}

// The mood's label. An urgent ask in the Buzón still outranks a request the Capitán waits on.
export function lookLabel(look: Look) {
  if (look.waiting && look.state !== "alert") return WAITING_LABELS[look.waiting];
  return MOOD_LABELS[look.state];
}

interface AvatarProps extends Omit<Look, "waiting"> {
  size: number;
  // The Capitán this character is. With it, the character plays that Capitán's gestures and its
  // eyes follow the pointer while it hovers. Without it, the character only shows its state.
  captainId?: string;
  // Plays the intro when this is the first chat of the Capitán opened in the session.
  introOnOpen?: boolean;
}

// Animated on web, where the character draws into the View's DOM node; a still SVG on native.
export function CaptainAvatar({
  shape,
  color,
  state,
  size,
  captainId,
  introOnOpen = false,
}: AvatarProps) {
  const node = useRef<View>(null);
  const handle = useRef<CharacterHandle | null>(null);
  const options = useMemo<CharacterOptions>(
    () => ({ shape, color, size, state }),
    [shape, color, size, state],
  );
  const initial = useRef(options);
  useEffect(() => {
    handle.current = mountCharacter(node.current, initial.current);
    return () => {
      handle.current?.destroy();
      handle.current = null;
    };
  }, []);
  useEffect(() => {
    handle.current?.update(options);
  }, [options]);
  useCaptainGestures(handle, captainId, introOnOpen);
  const enter = useCallback(() => handle.current?.followPointer(true), []);
  const leave = useCallback(() => handle.current?.followPointer(false), []);
  const box = useMemo(() => ({ width: size, height: size }), [size]);
  const still = useMemo(() => ({ svg: GrokBot.toSVG(shape, color, size) }), [shape, color, size]);
  if (Platform.OS !== "web") return <Icon icon={still} size={size} />;
  const hover = captainId !== undefined;
  return (
    <View
      ref={node}
      style={box}
      collapsable={false}
      onPointerEnter={hover ? enter : undefined}
      onPointerLeave={hover ? leave : undefined}
    />
  );
}

// The chat header's line under the name. `waiting` comes from the chat's own pending requests, which
// are current, instead of the overview's poll. The avatar mirrors it unless an urgent ask wins.
export function headerStatus(
  look: Look,
  waiting: Waiting | null,
  running: boolean,
  crewNote: string,
  domain: string,
) {
  const urgent = look.state === "alert";
  if (waiting) {
    const state: Mood = urgent ? "alert" : "notify";
    const text = urgent ? MOOD_LABELS.alert : WAITING_LABELS[waiting];
    return { text: `${text}${crewNote}`, live: true, state };
  }
  const state: Mood = running && look.state === "idle" ? "working" : look.state;
  if (running) return { text: `Trabajando…${crewNote}`, live: true, state };
  return { text: `${MOOD_LABELS[state]}${crewNote || ` · dominio ${domain}`}`, live: false, state };
}
