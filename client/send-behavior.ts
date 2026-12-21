// How a message goes out while the Capitán may be mid-turn. Mirrors Paseo's composer
// (packages/app/src/composer/input/state.ts): the default is to steer the running turn,
// and an alternate send (Ctrl/Cmd+Enter, long-press, the "Encolar" button) queues it.
export type SendBehavior = "steer" | "queue";

/** What a send does. Idle, there is nothing to steer, so it goes out as it always has. */
export function resolveSendBehavior(running: boolean, alternate: boolean): SendBehavior {
  if (!running) return "queue";
  return alternate ? "queue" : "steer";
}

/** The label and hint of the send button for the behavior the default send will use. */
export function sendLabel(running: boolean): string {
  return running ? "Enviar y guiar" : "Enviar";
}

/** Shown above the input while the Capitán works and a send would steer. */
export function composerHint(running: boolean, permissionCount: number): string | null {
  if (!running) return null;
  if (permissionCount > 0) {
    return "Hay un permiso pendiente: enviar ahora lo rechaza. Encolar el mensaje lo deja esperando.";
  }
  return "Enter guía el turno en curso. Ctrl+Enter o «Encolar» lo deja para después.";
}
