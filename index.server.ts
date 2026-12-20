import type { PluginServerContext } from "@getpaseo/plugin/server";
import { start, status } from "./server/harness";
import { captainsSettings } from "./shared/settings";
import { statusRpc } from "./shared/status";

export default function contribute(server: PluginServerContext) {
  const settings = server.registerSettings(captainsSettings);

  let current = settings.read().then((read) => {
    const root =
      read.status === "ready" ? read.values.root : captainsSettings.schema.parse({}).root;
    return start(root);
  });

  const unsubscribe = settings.subscribe((next) => {
    if (next.status !== "ready") return;
    current = current.then(async (previous) => {
      if (previous.layout.root === next.values.root) return previous;
      previous.state?.close();
      return start(next.values.root);
    });
  });

  current.then(
    (started) => console.log(`[captains] ready at ${started.layout.root}`),
    (error) => console.error("[captains] start failed", error),
  );

  server.handle(statusRpc, async () => status(await current));

  return async () => {
    unsubscribe();
    (await current).state?.close();
  };
}
