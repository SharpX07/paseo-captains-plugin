import type { PluginServerContext } from "@getpaseo/plugin/server";
import { readAttachment, saveAttachment } from "./server/attachments";
import { pruneBodega } from "./server/cleanup";
import { readDraft, writeDraft } from "./server/drafts";
import { searchFiles } from "./server/files";
import { Crew, type PaseoApi } from "./server/crew";
import { start } from "./server/harness";
import { registerHooks } from "./server/hooks";
import { Cards } from "./server/cards";
import { Replies } from "./server/replies";
import { stopMarinero } from "./server/stop";
import { captainCrew, overview, usageHistory } from "./server/overview";
import { systemStatus } from "./server/system";
import {
  answerAskRpc,
  captainCrewRpc,
  createCaptainRpc,
  createTicketRpc,
  markCaptainReadRpc,
  overviewRpc,
  retireCaptainRpc,
  searchFilesRpc,
  stopMarineroRpc,
  updateCaptainAvatarRpc,
  readAttachmentRpc,
  readDraftRpc,
  uploadAttachmentRpc,
  usageHistoryRpc,
  watchChatRpc,
  writeDraftRpc,
} from "./shared/rpc";
import { cardGetRpc, cardRespondRpc } from "./shared/cards";
import { locateFileRpc } from "./shared/file-link";
import { locateFile } from "./server/file-links";
import { bookmarkSettings } from "./shared/bookmarks";
import { captainsSettings } from "./shared/settings";
import { statusRpc } from "./shared/status";

const ASK_SWEEP_MS = 60_000;
const PRUNE_EVERY_MS = 6 * 60 * 60_000;

export default function contribute(server: PluginServerContext) {
  const settings = server.registerSettings(captainsSettings);
  server.registerSettings(bookmarkSettings);
  const defaults = captainsSettings.schema.parse({});

  let values = settings.read().then((read) => (read.status === "ready" ? read.values : defaults));
  let current = values.then((read) => start(read.root));

  const unsubscribe = settings.subscribe((next) => {
    if (next.status !== "ready") return;
    values = Promise.resolve(next.values);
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

  const crew = new Crew({
    started: () => current,
    settings: () => values,
    notifications: server.notifications,
  });

  // The SDK reaches the plugin only through handler and hook contexts. The ask sweep runs on a
  // timer, so it uses the last one seen.
  let paseo: PaseoApi | null = null;
  const remember = (next: PaseoApi) => {
    paseo = next;
  };

  const replies = new Replies({ settings: () => values, notifications: server.notifications });
  const vigia = crew.vigia;
  const cards = new Cards(async () => (await current).layout.root);
  const removeHooks = registerHooks(server, crew, vigia, remember, replies, cards);
  crew
    .reconcileMergeAsks()
    .catch((error: unknown) => console.error("[captains] merge reconcile failed", error));

  server.handle(statusRpc, async (_input, context) => {
    remember(context.paseo);
    return systemStatus(crew, context.paseo, await current);
  });
  server.handle(captainCrewRpc, async (input, context) => {
    remember(context.paseo);
    return captainCrew(crew, context.paseo, input.id);
  });
  server.handle(usageHistoryRpc, async (input) => usageHistory(crew, input.days));
  server.handle(markCaptainReadRpc, async (input) => {
    await crew.markCaptainRead(input.id, input.at);
    return { ok: true };
  });
  server.handle(stopMarineroRpc, async (input, context) => {
    remember(context.paseo);
    await stopMarinero(crew, context.paseo, input.agentId);
    return { ok: true };
  });
  server.handle(cardGetRpc, async (input) => ({ card: await cards.get(input.id) }));
  server.handle(cardRespondRpc, async (input, context) => {
    remember(context.paseo);
    return { card: await cards.respond(context.paseo, input.id, input.response) };
  });
  server.handle(watchChatRpc, async (input) => {
    replies.watch.report(input.id, input.visible);
    return { ok: true };
  });
  server.handle(retireCaptainRpc, async (input, context) => {
    remember(context.paseo);
    await crew.retireCaptain(context.paseo, input.id);
    return { ok: true };
  });
  server.handle(uploadAttachmentRpc, async (frame) =>
    saveAttachment((await current).layout.root, frame),
  );
  server.handle(readAttachmentRpc, async (input) =>
    readAttachment((await current).layout.root, input.path),
  );
  server.handle(readDraftRpc, async (input) => ({
    text: await readDraft((await current).layout.root, input.captainId),
  }));
  server.handle(writeDraftRpc, async (input) => {
    await writeDraft((await current).layout.root, input.captainId, input.text);
    return { ok: true };
  });
  server.handle(searchFilesRpc, async (input) => {
    const captain = (await crew.state()).captain(input.captainId);
    if (!captain) throw new Error(`No existe el Capitán ${input.captainId}`);
    return { entries: await searchFiles(captain.repo, input.query) };
  });
  server.handle(locateFileRpc, async (input, context) =>
    locateFile(crew, context.paseo, (await current).layout.bodega, input),
  );
  server.handle(overviewRpc, async (_input, context) => {
    remember(context.paseo);
    return overview(crew, context.paseo);
  });
  server.handle(createCaptainRpc, async (input, context) => {
    remember(context.paseo);
    return crew.createCaptain(context.paseo, input);
  });
  server.handle(updateCaptainAvatarRpc, async (input) =>
    crew.setCaptainAvatar(input.id, { shape: input.shape, color: input.color }),
  );
  server.handle(createTicketRpc, async (input, context) => {
    remember(context.paseo);
    return crew.createTicket(context.paseo, input);
  });
  server.handle(answerAskRpc, async (input, context) => {
    remember(context.paseo);
    return crew.answerAsk(context.paseo, input.id, input.answer);
  });

  let prunedAt = 0;
  const sweep = setInterval(() => {
    if (Date.now() - prunedAt > PRUNE_EVERY_MS) {
      prunedAt = Date.now();
      values
        .then((read) => pruneBodega(crew, read.bodegaRetentionDays))
        .catch((error: unknown) => console.error("[captains] Bodega prune failed", error));
    }
    if (!paseo) return;
    crew
      .retireExpiredAsks(paseo)
      .catch((error: unknown) => console.error("[captains] ask sweep failed", error));
    crew
      .retryTriage(paseo)
      .catch((error: unknown) => console.error("[captains] triage retry failed", error));
    crew.inspector
      .sweep(paseo)
      .catch((error: unknown) => console.error("[captains] inspector sweep failed", error));
    crew.merger
      .sweep(paseo)
      .catch((error: unknown) => console.error("[captains] merge sweep failed", error));
    crew
      .watchOutsideMerges(paseo)
      .catch((error: unknown) => console.error("[captains] outside-merge check failed", error));
    crew.stations
      .sweep(paseo)
      .catch((error: unknown) => console.error("[captains] station sweep failed", error));
    crew
      .ensureProfiles(paseo)
      .then(() => paseo && vigia.sweep(paseo))
      .catch((error: unknown) => console.error("[captains] vigia sweep failed", error));
  }, ASK_SWEEP_MS);

  return async () => {
    clearInterval(sweep);
    removeHooks();
    unsubscribe();
    (await current).state?.close();
  };
}
