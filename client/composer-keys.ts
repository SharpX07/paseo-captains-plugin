// Shortcuts from the Capitán chat's composer on web and Electron, as in Paseo's own composer:
// Mod+/ opens the model picker and Shift+Tab moves to the next mode.

export type ComposerShortcut = "model" | "mode";

export function composerShortcut(
  key: string,
  shift: boolean,
  mod: boolean,
): ComposerShortcut | null {
  if (mod && !shift && key === "/") return "model";
  if (shift && !mod && key === "Tab") return "mode";
  return null;
}

/** The mode after `current`, wrapping around; the first one when `current` is not listed. */
export function nextMode(modes: readonly { value: string }[], current: string | null) {
  if (modes.length === 0) return null;
  const index = modes.findIndex((mode) => mode.value === current);
  return modes[(index + 1) % modes.length]?.value ?? null;
}

type Listener = (shortcut: ComposerShortcut) => void;
const listeners = new Map<string, Listener>();

/** The open chat's controls take the shortcuts of their agent's composer. */
export function onComposerShortcut(agentId: string, listener: Listener) {
  listeners.set(agentId, listener);
  return () => {
    if (listeners.get(agentId) === listener) listeners.delete(agentId);
  };
}

export function runComposerShortcut(agentId: string, shortcut: ComposerShortcut) {
  listeners.get(agentId)?.(shortcut);
}
