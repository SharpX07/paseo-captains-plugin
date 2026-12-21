import { Linking, Platform } from "react-native";
import GrokBot, { type GrokBotState } from "./vendor/grokbot.js";

// This plugin typechecks without the DOM library. Declare only what this module uses.
declare const window: { open(url: string, target: string, features: string): unknown };
declare function btoa(data: string): string;
declare const document: {
  createElement(tag: "input"): PickerInput;
};

// The slice of the DOM's File that the chat attachments read.
export interface WebFile {
  name: string;
  type: string;
  size: number;
  arrayBuffer(): Promise<ArrayBuffer>;
}

interface PickerInput {
  type: string;
  multiple: boolean;
  files: ArrayLike<WebFile> | null;
  addEventListener(
    type: "change" | "cancel",
    listener: () => void,
    options?: { once: boolean },
  ): void;
  click(): void;
}

interface FileEvent {
  clipboardData?: { files: ArrayLike<WebFile> } | null;
  dataTransfer?: { files: ArrayLike<WebFile>; types: ArrayLike<string> } | null;
  preventDefault(): void;
}

interface FileTarget {
  addEventListener(type: string, listener: (event: FileEvent) => void): void;
  removeEventListener(type: string, listener: (event: FileEvent) => void): void;
}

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

// Attaching files needs the DOM's picker, clipboard and drop events. Native has none of them, so
// the control hides there.
export const canAttachFiles = Platform.OS === "web";

/** Opens the browser's file picker. Resolves with nothing when it is dismissed. */
export function pickFiles(): Promise<WebFile[]> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.multiple = true;
    input.addEventListener("change", () => resolve(Array.from(input.files ?? [])), { once: true });
    input.addEventListener("cancel", () => resolve([]), { once: true });
    input.click();
  });
}

/** Sends the files pasted or dropped on the node to `onFiles`. Returns the way to stop. */
export function listenForFiles(node: unknown, onFiles: (files: WebFile[]) => void) {
  if (Platform.OS !== "web" || !node) return () => {};
  const target = node as FileTarget;
  const onPaste = (event: FileEvent) => {
    const files = Array.from(event.clipboardData?.files ?? []);
    if (files.length === 0) return;
    event.preventDefault();
    onFiles(files);
  };
  const carriesFiles = (event: FileEvent) =>
    Array.from(event.dataTransfer?.types ?? []).includes("Files");
  const onDragOver = (event: FileEvent) => {
    if (carriesFiles(event)) event.preventDefault();
  };
  const onDrop = (event: FileEvent) => {
    if (!carriesFiles(event)) return;
    event.preventDefault();
    onFiles(Array.from(event.dataTransfer?.files ?? []));
  };
  target.addEventListener("paste", onPaste);
  target.addEventListener("dragover", onDragOver);
  target.addEventListener("drop", onDrop);
  return () => {
    target.removeEventListener("paste", onPaste);
    target.removeEventListener("dragover", onDragOver);
    target.removeEventListener("drop", onDrop);
  };
}

const BASE64_CHUNK = 0x8000;

export function toBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let at = 0; at < bytes.length; at += BASE64_CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(at, at + BASE64_CHUNK));
  }
  return btoa(binary);
}
