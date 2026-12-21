import { Platform } from "react-native";

interface FindKeyEvent {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  preventDefault(): void;
}
type Listener = (event: FindKeyEvent) => void;
type KeyTarget = Record<
  "addEventListener" | "removeEventListener",
  (t: "keydown", l: Listener) => void
>;

/** ⌘F or Ctrl+F opens find in the open chat, on web and Electron, instead of the browser's. */
export function listenForFindKey(onFind: () => void): () => void {
  if (Platform.OS !== "web") return () => {};
  const target = (globalThis as { document?: KeyTarget }).document;
  if (!target) return () => {};
  const listener = (event: FindKeyEvent) => {
    if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== "f") return;
    event.preventDefault();
    onFind();
  };
  target.addEventListener("keydown", listener);
  return () => target.removeEventListener("keydown", listener);
}
