import assert from "node:assert/strict";
import { test } from "node:test";
// @ts-expect-error TS5097: node runs this file directly and needs the extension.
import { type StoppableAgent, stopAgent } from "./stop-agent.ts";

type Snapshot = { status: string; pendingPermissions: { id: string }[] } | null;

function fakeAgent(snapshots: Snapshot[], respond?: () => Promise<void>) {
  const calls: string[] = [];
  const agent: StoppableAgent = {
    async refresh() {
      calls.push("refresh");
      const next = snapshots.length > 1 ? snapshots.shift() : snapshots[0];
      return next ? { agent: next } : null;
    },
    async reload() {
      calls.push("reload");
      return null;
    },
    async respondToPermission(options) {
      calls.push(`deny:${options.requestId}:${options.response.interrupt}`);
      if (respond) await respond();
    },
  };
  return { agent, calls };
}

test("stopAgent: a running turn is reloaded", async () => {
  const { agent, calls } = fakeAgent([{ status: "running", pendingPermissions: [] }]);
  await stopAgent(agent);
  assert.deepEqual(calls, ["refresh", "reload"]);
});

test("stopAgent: an idle agent is left alone", async () => {
  const { agent, calls } = fakeAgent([{ status: "idle", pendingPermissions: [] }]);
  await stopAgent(agent);
  assert.deepEqual(calls, ["refresh"]);
});

test("stopAgent: a pending permission is denied with interrupt, without reload", async () => {
  const { agent, calls } = fakeAgent([{ status: "running", pendingPermissions: [{ id: "p1" }] }]);
  await stopAgent(agent);
  assert.deepEqual(calls, ["refresh", "deny:p1:true"]);
});

test("stopAgent: a permission answered elsewhere falls back to reload", async () => {
  const { agent, calls } = fakeAgent(
    [
      { status: "running", pendingPermissions: [{ id: "p1" }] },
      { status: "running", pendingPermissions: [] },
    ],
    () => Promise.reject(new Error("gone")),
  );
  await stopAgent(agent);
  assert.deepEqual(calls, ["refresh", "deny:p1:true", "refresh", "reload"]);
});

test("stopAgent: a deny that fails while the permission is still there throws", async () => {
  const { agent } = fakeAgent([{ status: "running", pendingPermissions: [{ id: "p1" }] }], () =>
    Promise.reject(new Error("offline")),
  );
  await assert.rejects(stopAgent(agent), /offline/);
});

test("stopAgent: a missing agent throws", async () => {
  const { agent } = fakeAgent([null]);
  await assert.rejects(stopAgent(agent), /ya no está disponible/);
});
