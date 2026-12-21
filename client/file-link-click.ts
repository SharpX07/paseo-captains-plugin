// Adaptado de paseo-bots (MIT): client/file-link-click.ts
import { Platform } from "react-native";
import { parseFileLink } from "../shared/file-link";

interface LinkNode {
  getAttribute(name: "href"): string | null;
}
interface LinkClick {
  target: unknown;
  button: number;
  shiftKey: boolean;
  altKey: boolean;
  defaultPrevented: boolean;
  preventDefault(): void;
  stopPropagation(): void;
}
type Listener = (event: LinkClick) => void;
type ClickTarget = Record<
  "addEventListener" | "removeEventListener",
  (type: "click", listener: Listener, capture: boolean) => void
>;

function hrefOf(target: unknown): string | null {
  const closest = (target as { closest?: (selector: string) => LinkNode | null } | null)?.closest;
  if (typeof closest !== "function") return null;
  return closest.call(target, "a[href]")?.getAttribute("href") ?? null;
}

/**
 * A click on a link inside the pane whose href is a file path goes to `onPath`, on web and
 * Electron. Paseo's own handler for it needs a workspace the plugin screen does not have, so it
 * runs in the capture phase, before Paseo's. Other links and other clicks are left alone.
 */
export function listenForFileLinks(
  getPane: () => unknown,
  onPath: (href: string) => void,
): () => void {
  if (Platform.OS !== "web") return () => {};
  const target = (globalThis as { document?: ClickTarget }).document;
  if (!target) return () => {};
  const listener = (event: LinkClick) => {
    const pane = getPane() as { contains?: (node: unknown) => boolean } | null;
    if (!pane?.contains?.(event.target)) return;
    const href = hrefOf(event.target);
    if (!href || !parseFileLink(href, "/repo")) return;
    const handled = event.defaultPrevented;
    event.preventDefault();
    event.stopPropagation();
    if (handled || event.button !== 0 || event.shiftKey || event.altKey) return;
    onPath(href);
  };
  target.addEventListener("click", listener, true);
  return () => target.removeEventListener("click", listener, true);
}
