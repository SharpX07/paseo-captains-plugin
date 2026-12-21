import assert from "node:assert/strict";
import { test } from "node:test";
// Run with: node --experimental-transform-types --import ./tests/resolve-ts.mjs --test server/profiles.test.ts
// (from captains/plugin).
// @ts-expect-error TS5097: node runs this file directly and needs the extension.
import { captainsSettings } from "../shared/settings.ts";
import type { PaseoApi } from "./crew.ts";
import {
  attendedMode,
  ensureProfiles,
  ensureStationProfile,
  PROFILE_IDS,
  providerFor,
  resolveUnattendedMode,
  unattendedMode,
  // @ts-expect-error TS5097: node runs this file directly and needs the extension.
} from "./profiles.ts";

interface Profile {
  extends: string;
  env?: Record<string, string>;
  options?: unknown;
}

async function profiles(roles?: Record<string, unknown>) {
  const settings = captainsSettings.schema.parse(roles ? { roles } : {});
  let patched: Record<string, Profile> = {};
  const paseo = {
    config: {
      patch: async (patch: { providers: Record<string, Profile> }) => {
        patched = { ...patched, ...patch.providers };
      },
    },
  } as unknown as PaseoApi;
  await ensureProfiles(paseo, settings);
  return { patched, settings, paseo };
}

test("no profile cuts the user's environment", async () => {
  const { patched } = await profiles();
  for (const id of Object.values(PROFILE_IDS)) {
    assert.equal(patched[id].options, undefined, id);
    assert.equal(patched[id].env?.ENABLE_CLAUDEAI_MCP_SERVERS, undefined, id);
  }
  assert.equal(patched[PROFILE_IDS.marinero].env, undefined);
});

test("the Capitán gets the configured context window, by default 170K", async () => {
  const { patched } = await profiles();
  assert.equal(patched[PROFILE_IDS.capitan].env?.CLAUDE_CODE_AUTO_COMPACT_WINDOW, "170000");
  assert.equal(patched[PROFILE_IDS.marinero].env?.CLAUDE_CODE_AUTO_COMPACT_WINDOW, undefined);
});

test("a null window leaves Claude Code's own", async () => {
  const { patched } = await profiles({
    practico: { provider: "claude", model: "claude-haiku-5-5" },
    capitan: { provider: "claude", model: "claude-opus-5-5", contextWindowTokens: null },
    marinero: { provider: "claude", model: "claude-sonnet-5-5" },
    inspector: { provider: "claude", model: "claude-opus-5-5" },
  });
  assert.equal(patched[PROFILE_IDS.capitan].env?.CLAUDE_CODE_AUTO_COMPACT_WINDOW, undefined);
});

test("only the Inspector writes 5-minute cache entries", async () => {
  const { patched } = await profiles();
  assert.equal(patched[PROFILE_IDS.inspector].env?.FORCE_PROMPT_CACHING_5M, "1");
  for (const id of [PROFILE_IDS.capitan, PROFILE_IDS.marinero]) {
    assert.equal(patched[id].env?.FORCE_PROMPT_CACHING_5M, undefined, id);
  }
});

test("a role on another provider gets none of Claude Code's variables", async () => {
  const { patched } = await profiles({
    practico: { provider: "claude", model: "claude-haiku-5-5" },
    capitan: { provider: "codex", model: "gpt-5" },
    marinero: { provider: "claude", model: "claude-sonnet-5-5" },
    inspector: { provider: "codex", model: "gpt-5" },
  });
  assert.equal(patched[PROFILE_IDS.capitan].extends, "codex");
  assert.equal(patched[PROFILE_IDS.capitan].env, undefined);
  assert.equal(patched[PROFILE_IDS.inspector].env, undefined);
});

test("a station's Marinero profile is the daemon's one", async () => {
  const { patched, settings } = await profiles();
  let station: Record<string, Profile> = {};
  await ensureStationProfile(
    {
      config: {
        patch: async (patch: { providers: Record<string, Profile> }) => {
          station = patch.providers;
        },
      },
    } as unknown as PaseoApi,
    settings,
  );
  assert.deepEqual(station[PROFILE_IDS.marinero], patched[PROFILE_IDS.marinero]);
});

test("the Práctico has no profile of its own", async () => {
  const { patched, settings } = await profiles();
  assert.deepEqual(Object.keys(patched).sort(), [
    PROFILE_IDS.capitan,
    PROFILE_IDS.inspector,
    PROFILE_IDS.marinero,
  ]);
  assert.equal(providerFor(settings, "capitan"), "captains-capitan/claude-opus-5-5");
});

test("an old settings file without contextWindowTokens gets the default", () => {
  const settings = captainsSettings.schema.parse({
    roles: {
      practico: { provider: "claude", model: "claude-haiku-5-5" },
      capitan: { provider: "claude", model: "claude-opus-5-5" },
      marinero: { provider: "claude", model: "claude-sonnet-5-5" },
      inspector: { provider: "claude", model: "claude-opus-5-5" },
    },
  });
  assert.equal(settings.roles.capitan.contextWindowTokens, 170_000);
});

const AGENT_PASEO_TOOLS_OFF = [
  "create_agent",
  "create_workspace",
  "archive_workspace",
  "send_agent_prompt",
  "subscribe_agent",
  "cancel_agent",
  "archive_agent",
  "kill_agent",
  "update_agent",
  "set_agent_mode",
  "respond_to_permission",
  "create_schedule",
  "create_heartbeat",
  "list_hosts",
];
const NO_MERGE_NOR_CLI = [
  "Bash(gh pr merge:*)",
  "Bash(git push --force:*)",
  "Bash(git push -f:*)",
  "Bash(git push --force-with-lease:*)",
  "Bash(paseo:*)",
  "Bash(npx paseo:*)",
  "Bash(npm run cli:*)",
];

test("with claude in every role the profiles are the ones before providers were chosen", async () => {
  const { patched } = await profiles();
  assert.deepEqual(JSON.parse(JSON.stringify(patched)), {
    "captains-capitan": {
      extends: "claude",
      label: "Capitán (Capitanes)",
      description: "Perfil del harness para Capitanes. Lo mantiene el plugin Capitanes.",
      env: { CLAUDE_CODE_AUTO_COMPACT_WINDOW: "170000" },
      disallowedTools: ["Task", "Agent", "Workflow", ...NO_MERGE_NOR_CLI],
      paseoTools: { disabledTools: ["list_hosts"] },
    },
    "captains-marinero": {
      extends: "claude",
      label: "Marinero (Capitanes)",
      description: "Perfil del harness para Marineros. Lo mantiene el plugin Capitanes.",
      disallowedTools: ["Task", "Agent", "Workflow", "ReportFindings", ...NO_MERGE_NOR_CLI],
      paseoTools: { disabledTools: AGENT_PASEO_TOOLS_OFF },
    },
    "captains-inspector": {
      extends: "claude",
      label: "Inspector (Capitanes)",
      description: "Perfil del harness para el Inspector. Lo mantiene el plugin Capitanes.",
      env: { FORCE_PROMPT_CACHING_5M: "1" },
      disallowedTools: [
        "Task",
        "Agent",
        "Workflow",
        "Edit",
        "MultiEdit",
        "Write",
        "NotebookEdit",
        "Bash",
      ],
      paseoTools: { disabledTools: AGENT_PASEO_TOOLS_OFF },
    },
  });
});

test("every role on codex extends codex, gets no Claude variables and codex's unattended mode", async () => {
  const codex = { provider: "codex", model: "gpt-5.4" };
  const { patched } = await profiles({
    practico: codex,
    capitan: { ...codex, contextWindowTokens: 170_000 },
    marinero: codex,
    inspector: codex,
  });
  for (const id of Object.values(PROFILE_IDS)) {
    assert.equal(patched[id].extends, "codex", id);
    assert.equal(patched[id].env, undefined, id);
  }
  assert.equal(unattendedMode("codex"), "full-access");
});

const CLAUDE_MODES = [
  { id: "plan", permissionTier: "planning" },
  { id: "default", permissionTier: "safe" },
  { id: "auto", permissionTier: "moderate" },
  { id: "bypassPermissions", permissionTier: "dangerous", isUnattended: true },
];

test("the unattended mode comes from the provider's modes, the table when they are unknown", () => {
  assert.equal(unattendedMode("claude"), "bypassPermissions");
  assert.equal(unattendedMode("claude", CLAUDE_MODES), "bypassPermissions");
  assert.equal(unattendedMode("copilot"), "allow-all");
  assert.equal(unattendedMode("omp"), "full");
  // OpenCode has no unattended mode: it runs in its default.
  assert.equal(unattendedMode("opencode"), undefined);
  assert.equal(unattendedMode("opencode", [{ id: "build" }, { id: "plan" }]), undefined);
  // A plugin provider or a profile the table does not know gets the mode Paseo marks.
  const plugin = [
    { id: "default" },
    { id: "auto", isUnattended: false },
    { id: "full-access", isUnattended: true },
  ];
  assert.equal(unattendedMode("antigravity", plugin), "full-access");
  assert.equal(unattendedMode("zai", CLAUDE_MODES), "bypassPermissions");
  // A known mode the provider no longer lists is never sent.
  assert.equal(unattendedMode("codex", [{ id: "auto" }]), undefined);
});

test("the Práctico's mode is Claude's default, or the provider's safe mode", () => {
  assert.equal(attendedMode("claude"), "default");
  assert.equal(attendedMode("claude", CLAUDE_MODES), "default");
  assert.equal(
    attendedMode("antigravity", [{ id: "full-access" }, { id: "default", permissionTier: "safe" }]),
    "default",
  );
  assert.equal(attendedMode("opencode", [{ id: "build", permissionTier: "moderate" }]), undefined);
});

test("resolving the mode reads Paseo's modes and falls back to the table when it cannot", async () => {
  const paseo = (listModes: (provider: string) => Promise<unknown>) =>
    ({ providers: { listModes } }) as unknown as PaseoApi;
  assert.equal(
    await resolveUnattendedMode(
      paseo(async () => ({ modes: CLAUDE_MODES })),
      "zai",
    ),
    "bypassPermissions",
  );
  assert.equal(
    await resolveUnattendedMode(
      paseo(async () => {
        throw new Error("offline");
      }),
      "codex",
    ),
    "full-access",
  );
  assert.equal(
    await resolveUnattendedMode(
      paseo(async () => ({ modes: [], error: "boom" })),
      "claude",
    ),
    "bypassPermissions",
  );
});
