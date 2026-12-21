import assert from "node:assert/strict";
import { test } from "node:test";
import {
  ChatWatch,
  GENERIC_FAILED_BODY,
  GENERIC_REPLY_BODY,
  isSilentReply,
  lastReply,
  replyExcerpt,
  replyNotification,
  WATCHED_MS,
  // @ts-expect-error TS5097: node runs this file directly and needs the extension.
} from "./reply-notification.ts";

const base = {
  captainId: "capitan-fork",
  outcome: "completed" as const,
  reply: "Listo: **PR #26** abierto.",
  turnId: "t1",
  hideBody: false,
};

test("replyExcerpt: markdown becomes one plain line, cut with an ellipsis", () => {
  assert.equal(replyExcerpt("# Hola\n\n- **uno** y `dos`\n```ts\nx\n```"), "Hola uno y dos");
  assert.equal(replyExcerpt("a".repeat(10), 5), "aaaa…");
});

test("isSilentReply: empty and nothing-to-report replies", () => {
  assert.equal(isSilentReply("  "), true);
  assert.equal(isSilentReply("HEARTBEAT_OK"), true);
  assert.equal(isSilentReply("[silent]."), true);
  assert.equal(isSilentReply("Hecho"), false);
});

test("replyNotification: a reply carries its excerpt and opens the chat", () => {
  const sent = replyNotification(base);
  assert.equal(sent?.title, "capitan-fork respondió");
  assert.equal(sent?.body, "Listo: PR #26 abierto.");
  assert.equal(sent?.key, "reply:capitan-fork:t1");
  assert.deepEqual(sent?.open, {
    type: "screen",
    screenId: "chat",
    params: { id: "capitan-fork" },
  });
});

test("replyNotification: hideBody leaves the excerpt out", () => {
  assert.equal(replyNotification({ ...base, hideBody: true })?.body, GENERIC_REPLY_BODY);
  const failed = replyNotification({ ...base, outcome: "failed", error: "secret", hideBody: true });
  assert.equal(failed?.body, GENERIC_FAILED_BODY);
});

test("replyNotification: canceled and silent turns don't notify; failures do", () => {
  assert.equal(replyNotification({ ...base, outcome: "canceled" }), null);
  assert.equal(replyNotification({ ...base, reply: "NO_REPLY" }), null);
  const failed = replyNotification({ ...base, outcome: "failed", reply: "", error: "boom" });
  assert.equal(failed?.title, "capitan-fork falló");
  assert.equal(failed?.body, "No pudo terminar: boom");
});

test("ChatWatch: a report holds for the window and a hidden report clears it", () => {
  let now = 1_000;
  const watch = new ChatWatch(() => now);
  assert.equal(watch.isWatched("a"), false);
  watch.report("a", true);
  now += WATCHED_MS;
  assert.equal(watch.isWatched("a"), true);
  now += 1;
  assert.equal(watch.isWatched("a"), false);
  watch.report("a", true);
  watch.report("a", false);
  assert.equal(watch.isWatched("a"), false);
});

test("lastReply: the turn's last assistant message, other turns aside", () => {
  const entries = [
    { turnId: "t1", item: { type: "assistant_message", text: "viejo" } },
    { turnId: "t2", item: { type: "assistant_message", text: "Miro el PR" } },
    { turnId: "t2", item: { type: "tool_call" } },
    { turnId: "t2", item: { type: "assistant_message", text: "Listo" } },
    { turnId: "t3", item: { type: "assistant_message", text: "otro turno" } },
  ];
  assert.equal(lastReply(entries, "t2"), "Listo");
  assert.equal(lastReply(entries, "t9"), "");
  assert.equal(lastReply(entries, null), "otro turno");
});
