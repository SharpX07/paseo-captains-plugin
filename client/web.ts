import { Linking, Platform } from "react-native";
import GrokBot, { type GrokBotState } from "./vendor/grokbot.js";

// This plugin typechecks without the DOM library. Declare only what this module uses.
declare const window: { open(url: string, target: string, features: string): unknown };

export async function openExternal(url: string): Promise<void> {
  if (Platform.OS === "web") {
    window.open(url, "_blank", "noopener,noreferrer");
    return;
  }
  await Linking.openURL(url);
}

export interface CharacterOptions {
  shape: string;
  color: string;
  size: number;
  state: GrokBotState;
}

export interface CharacterHandle {
  update(options: CharacterOptions): void;
  destroy(): void;
}

// Mounts an animated character into the DOM node behind a react-native-web View. Native has no DOM,
// so it gets null and draws the static SVG instead.
export function mountCharacter(node: unknown, options: CharacterOptions): CharacterHandle | null {
  if (Platform.OS !== "web" || !node) return null;
  const bot = new GrokBot(node, { ...options, extent: 1.5 });
  let current = options;
  return {
    update(next) {
      if (next.shape !== current.shape) bot.setShape(next.shape);
      if (next.color !== current.color) bot.setColor(next.color);
      if (next.size !== current.size) bot.setSize(next.size);
      if (next.state !== current.state) bot.setState(next.state);
      current = next;
    },
    destroy() {
      bot.destroy();
    },
  };
}
