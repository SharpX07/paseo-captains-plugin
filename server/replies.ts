import type { PluginServerContext, PluginTurnOutcome } from "@getpaseo/plugin/server";
import {
  ChatWatch,
  lastReply,
  replyNotification,
  type TurnEntry,
} from "../shared/reply-notification";
import type { CaptainsSettings } from "../shared/settings";
import type { PaseoApi } from "./crew";

// Pushes when a Capitán's turn ends, unless Miguel has its chat on screen. Paseo leaves background
// agents such as the Capitán out of its own notifications.
export class Replies {
  readonly watch = new ChatWatch();

  constructor(
    private readonly deps: {
      settings: () => Promise<CaptainsSettings>;
      notifications: PluginServerContext["notifications"];
    },
  ) {}

  async turnEnded(
    paseo: PaseoApi,
    input: {
      captainId: string;
      agentId: string;
      turnId: string | null;
      outcome: PluginTurnOutcome;
    },
  ) {
    if (this.watch.isWatched(input.captainId)) return;
    const { notifications } = await this.deps.settings();
    if (!notifications.replies) return;
    let reply = "";
    if (input.outcome.kind === "completed") {
      const page = await paseo.agents
        .ref(input.agentId)
        .timeline.refetch({ direction: "tail", limit: 1, wholeTurns: true });
      reply = lastReply(page.entries as unknown as TurnEntry[], input.turnId);
    }
    const notification = replyNotification({
      captainId: input.captainId,
      outcome: input.outcome.kind,
      reply,
      error: input.outcome.kind === "failed" ? input.outcome.error.message : null,
      turnId: input.turnId,
      hideBody: notifications.hideBody,
    });
    if (notification) await this.deps.notifications.send(notification);
  }
}
