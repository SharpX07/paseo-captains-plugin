import assert from "node:assert/strict";
import { test } from "node:test";
// Run with: node --experimental-transform-types --import ./tests/resolve-ts.mjs --test server/profiles.test.ts
// (from captains/plugin).
// @ts-expect-error TS5097: node runs this file directly and needs the extension.
import { captainsSettings } from "../shared/settings.ts";
import type { PaseoApi } from "./crew.ts";
// @ts-expect-error TS5097: node runs this file directly and needs the extension.
import { ensureProfiles, ensureStationProfile, PROFILE_IDS, providerFor } from "./profiles.ts";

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
