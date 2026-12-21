import { Linking, Platform } from "react-native";
import { type Gesture, pointerLook } from "./character-events";
import GrokBot, { type GrokBotState } from "./vendor/grokbot.js";

// This plugin typechecks without the DOM library. Declare only what this module uses.
declare const window: {
  matchMedia(query: string): { matches: boolean };
  open(url: string, target: string, features: string): unknown;
  addEventListener(
    type: "pointermove",
    listener: (event: PointerPosition) => void,
    options?: { passive: boolean },
  ): void;
  removeEventListener(type: "pointermove", listener: (event: PointerPosition) => void): void;
  addEventListener(type: "keydown", listener: (event: ViewerEvent) => void, capture: boolean): void;
  removeEventListener(
    type: "keydown",
    listener: (event: ViewerEvent) => void,
    capture: boolean,
  ): void;
};
declare function btoa(data: string): string;
declare const document: {
  createElement(tag: "input"): PickerInput;
  createElement(tag: "div"): Sentinel;
  body: { appendChild(node: Sentinel): unknown };
};

// The slices of the DOM that the viewer's Escape and wheel handling read.
interface Sentinel {
  popover: string;
  showPopover(): void;
  hidePopover(): void;
  remove(): void;
}

interface ViewerEvent {
  key: string;
  deltaY: number;
  clientX: number;
  clientY: number;
  preventDefault(): void;
  stopImmediatePropagation(): void;
}

interface WheelTarget {
  getBoundingClientRect(): { left: number; top: number };
  addEventListener(type: "wheel", listener: (event: ViewerEvent) => void, options: object): void;
  removeEventListener(type: "wheel", listener: (event: ViewerEvent) => void): void;
}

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

interface PointerPosition {
  clientX: number;
  clientY: number;
}

interface Measurable {
  getBoundingClientRect(): { left: number; top: number; width: number; height: number };
}

// The vendored library has these, but its typings only cover what the plugin used at first.
interface GestureBot extends GrokBot {
  intro(): unknown;
  shake(): unknown;
  surprise(): unknown;
  look(x: number, y: number, hold?: number): unknown;
}

export interface CharacterHandle {
  update(options: CharacterOptions): void;
  /** Plays a one-shot move. It runs over the current state and ends back in it. */
  play(gesture: Gesture): void;
  /** While on, the eyes follow the pointer; off hands them back to the autonomous glances. */
  followPointer(active: boolean): void;
  destroy(): void;
}

// The library ignores the pointer in these states; so does the follow.
const IGNORES_POINTER: ReadonlySet<GrokBotState> = new Set(["sleeping", "typing", "alert"]);
// How long one pointer move holds the look. Moving keeps renewing it; stopping lets it lapse.
const FOLLOW_HOLD_SECONDS = 1.2;

// Mounts an animated character into the DOM node behind a react-native-web View. Native has no DOM,
// so it gets null and draws the static SVG instead.
export function mountCharacter(node: unknown, options: CharacterOptions): CharacterHandle | null {
  if (Platform.OS !== "web" || !node) return null;
  const bot = new GrokBot(node, { ...options, extent: 1.5 }) as GestureBot;
  let current = options;
  let onMove: ((event: PointerPosition) => void) | null = null;
  const stopFollowing = () => {
    if (onMove) window.removeEventListener("pointermove", onMove);
    onMove = null;
  };
  return {
    update(next) {
      if (next.shape !== current.shape) bot.setShape(next.shape);
      if (next.color !== current.color) bot.setColor(next.color);
      if (next.size !== current.size) bot.setSize(next.size);
      if (next.state !== current.state) bot.setState(next.state);
      current = next;
    },
    play(gesture) {
      switch (gesture) {
        case "intro":
          bot.intro();
          break;
        case "bounce":
          bot.bounce();
          break;
        case "spin":
          bot.spin();
          break;
        case "shake":
          bot.shake();
          break;
        case "surprise":
          bot.surprise();
          break;
      }
    },
    followPointer(active) {
      if (!active) {
        stopFollowing();
        return;
      }
      if (onMove) return;
      onMove = (event) => {
        if (IGNORES_POINTER.has(current.state)) return;
        const box = (node as Measurable).getBoundingClientRect();
        const at = pointerLook(box, event.clientX, event.clientY);
        bot.look(at.x, at.y, FOLLOW_HOLD_SECONDS);
      };
      window.addEventListener("pointermove", onMove, { passive: true });
    },
    destroy() {
      stopFollowing();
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

/** Holds an empty, invisible `popover="manual"` element open: Paseo's shortcut engine ignores
 * Escape while any `:popover-open` element exists (keyboard/internal/dom-popover.web.ts), so
 * Escape stops interrupting the agent. Returns the way to remove it; without the Popover API
 * there is nothing to hold. */
function holdPopoverOpen() {
  const sentinel = document.createElement("div");
  sentinel.popover = "manual";
  try {
    document.body.appendChild(sentinel);
    sentinel.showPopover();
  } catch {
    sentinel.remove();
    return () => {};
  }
  return () => {
    try {
      sentinel.hidePopover();
    } catch {
      // Already hidden.
    }
    sentinel.remove();
  };
}

/** While on, Escape calls `onEscape` and stays out of Paseo's shortcuts: the sentinel popover makes
 * its keyboard source leave the key alone. Returns the way to stop, which also runs when the
 * caller unmounts. */
export function listenForEscape(onEscape: () => void) {
  if (Platform.OS !== "web") return () => {};
  const releasePopover = holdPopoverOpen();
  const onKeyDown = (event: ViewerEvent) => {
    if (event.key !== "Escape") return;
    event.preventDefault();
    event.stopImmediatePropagation();
    onEscape();
  };
  window.addEventListener("keydown", onKeyDown, true);
  return () => {
    window.removeEventListener("keydown", onKeyDown, true);
    releasePopover();
  };
}

// Hover exists only where a mouse-like pointer drives the UI. A touch-first browser (iPad Safari)
// is web yet cannot hover, so ask the pointer, not the platform. Paseo's own `useRevealsWithoutHover`
// asks the same media query; the plugin SDK does not expose it. Native has no hover events.
export function hasFinePointer(): boolean {
  if (Platform.OS !== "web" || typeof window.matchMedia !== "function") return false;
  return window.matchMedia("(hover: hover) and (pointer: fine)").matches;
}

/** Sends the mouse wheel over the node to `onWheel`, the pointer measured from the node's top-left
 * corner, and keeps the page from scrolling. Returns the way to stop. */
export function listenForWheel(
  node: unknown,
  onWheel: (wheel: { deltaY: number; x: number; y: number }) => void,
) {
  if (Platform.OS !== "web" || !node) return () => {};
  const target = node as WheelTarget;
  const listener = (event: ViewerEvent) => {
    event.preventDefault();
    const box = target.getBoundingClientRect();
    onWheel({ deltaY: event.deltaY, x: event.clientX - box.left, y: event.clientY - box.top });
  };
  target.addEventListener("wheel", listener, { passive: false });
  return () => target.removeEventListener("wheel", listener);
}
