import type { PluginIconProps } from "@getpaseo/plugin/client";
import { Icon } from "@getpaseo/plugin/client/ui";
import { type ComponentType, useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { Platform, View } from "react-native";
import { avatarFor } from "../shared/avatar";
import type { AskView } from "../shared/rpc";
import { type CaptainOverview, pendingAsks } from "./overview";
import type { GrokBotState } from "./vendor/grokbot.js";
import GrokBot from "./vendor/grokbot.js";
import { type CharacterHandle, type CharacterOptions, mountCharacter } from "./web";

export type Mood = GrokBotState;

// What the Capitán is doing, as the character shows it. The Buzón wins: an ask is what needs Miguel.
export function captainMood(captain: CaptainOverview, asks: readonly AskView[]): Mood {
  const mine = pendingAsks(asks, captain.id);
  if (mine.some((ask) => ask.urgent)) return "alert";
  if (mine.length > 0) return "notify";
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

export interface Look {
  shape: string;
  color: string;
  state: Mood;
}

export function lookFor(captain: CaptainOverview, asks: readonly AskView[]): Look {
  return { ...avatarFor(captain), state: captainMood(captain, asks) };
}

interface AvatarProps extends Look {
  size: number;
}

// Animated on web, where the character draws into the View's DOM node; a still SVG on native.
export function CaptainAvatar({ shape, color, state, size }: AvatarProps) {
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
  const box = useMemo(() => ({ width: size, height: size }), [size]);
  const still = useMemo(() => ({ svg: GrokBot.toSVG(shape, color, size) }), [shape, color, size]);
  if (Platform.OS !== "web") return <Icon icon={still} size={size} />;
  return <View ref={node} style={box} collapsable={false} />;
}

// Sidebar rows take an icon component, which must keep its identity across renders. Each Capitán
// gets one component; it reads its current look from this store, which the sidebar fills.
const looks = new Map<string, Look>();
const listeners = new Set<() => void>();
const icons = new Map<string, ComponentType<PluginIconProps>>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function sameLook(a: Look | undefined, b: Look) {
  return a?.shape === b.shape && a.color === b.color && a.state === b.state;
}

export function publishLooks(next: ReadonlyMap<string, Look>) {
  let changed = false;
  for (const [id, look] of next) {
    if (sameLook(looks.get(id), look)) continue;
    looks.set(id, look);
    changed = true;
  }
  if (changed) for (const listener of listeners) listener();
}

// The sidebar row draws its icon small; the character gets a little more room than a glyph.
const SIDEBAR_SCALE = 1.4;

export function captainIcon(captainId: string): ComponentType<PluginIconProps> {
  const existing = icons.get(captainId);
  if (existing) return existing;
  function CaptainIcon({ size }: PluginIconProps) {
    const look = useSyncExternalStore(subscribe, () => looks.get(captainId));
    const big = Math.round(size * SIDEBAR_SCALE);
    const frame = useMemo(() => ({ margin: (size - big) / 2 }), [size, big]);
    if (!look) return null;
    return (
      <View style={frame}>
        <CaptainAvatar shape={look.shape} color={look.color} state={look.state} size={big} />
      </View>
    );
  }
  icons.set(captainId, CaptainIcon);
  return CaptainIcon;
}
