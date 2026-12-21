import type { PluginHandlerContext } from "@getpaseo/plugin/server";
import type { CaptainsSettings } from "../shared/settings";

type PaseoApi = PluginHandlerContext["paseo"];

// The harness runs each role on its own provider profile, derived from the provider the settings
// choose for that role. The profile carries what must hold whatever the agent is told: no
// in-process subagents (the Capitán's crew are Paseo agents it can see and wake on), and nobody
// merges.
export const PROFILE_IDS = {
  capitan: "captains-capitan",
  marinero: "captains-marinero",
  inspector: "captains-inspector",
} as const;

export type ProfileRole = keyof typeof PROFILE_IDS;

const NO_MERGE = [
  "Bash(gh pr merge:*)",
  "Bash(git push --force:*)",
  "Bash(git push -f:*)",
  "Bash(git push --force-with-lease:*)",
];
// The paseo CLI reaches every host and agent (`--host`, `--json`, `npx`, `npm run cli`). Claude
// Code's deny wins over allow, so the whole CLI is denied rather than all but host and plugin.
const NO_PASEO_CLI = ["Bash(paseo:*)", "Bash(npx paseo:*)", "Bash(npm run cli:*)"];
const NO_IN_PROCESS_SUBAGENTS = ["Task", "Agent", "Workflow"];
// Claude Code's code-review report. A Marinero that calls it believes it has reported and ends
// its turn without the harness's report.
const NOT_A_REPORT = ["ReportFindings"];

// A Marinero works on what its Capitán gave it. It does not launch agents or schedules, and it does
// not steer other agents.
const MARINERO_PASEO_TOOLS_OFF = [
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
  // Lists every connected host, not only this fleet's stations.
  "list_hosts",
];

// The Inspector reads and judges. It runs unattended, so it cannot ask before reading the Bodega
// outside its working directory; instead it loses every tool that writes or runs code.
const READ_ONLY = ["Edit", "MultiEdit", "Write", "NotebookEdit", "Bash"];

// The provider's mode for agents nobody watches. Merges and force pushes stay blocked by the
// profile's disallowed tools (Claude only: other providers ignore them) and by branch protection.
// Paseo marks that mode isUnattended in the modes it lists; this table mirrors its provider
// manifest for when the modes cannot be read. OpenCode and Pi have none: they run in their default.
const UNATTENDED_MODE: Record<string, string> = {
  claude: "bypassPermissions",
  codex: "full-access",
  copilot: "allow-all",
  omp: "full",
};

// The mode for an agent that needs no tools and must not run one, like the Práctico: in Claude's
// "Always ask" a tool request stops the turn unanswered.
const ATTENDED_MODE: Record<string, string> = { claude: "default", omp: "ask" };

// A mode as Paseo lists it. isUnattended and permissionTier come in the data, not in the SDK type.
export interface ProviderMode {
  id: string;
  isUnattended?: boolean;
  permissionTier?: string;
}

// Harness agents load the user's whole environment, like any Paseo agent: Paseo asks Claude Code
// for the user, project and local settings sources, and the profiles leave that alone. They only
// add Claude Code variables a role needs, and only when the role runs on Claude Code itself.
function claudeEnv(provider: string, env: Record<string, string>) {
  return provider === "claude" ? { env } : {};
}

// The Capitán gets a smaller context window than its model's, so it compacts sooner.
function capitanEnv(settings: CaptainsSettings): Record<string, string> {
  const tokens = settings.roles.capitan.contextWindowTokens;
  return tokens ? { CLAUDE_CODE_AUTO_COMPACT_WINDOW: String(tokens) } : {};
}

// The Inspector lives one to three minutes, so a 5-minute cache entry is enough and costs half of
// the default 1-hour write. The Capitán and the Marineros stay quiet longer than 5 minutes between
// turns and keep the default.
const INSPECTOR_ENV = { FORCE_PROMPT_CACHING_5M: "1" };

// With the provider's real modes, a known mode it lacks is never sent, and a provider the table
// does not know (a plugin, or a profile that extends a built-in) gets the one Paseo marks.
export function unattendedMode(provider: string, modes?: ProviderMode[]): string | undefined {
  const known = UNATTENDED_MODE[provider];
  if (!modes?.length) return known;
  if (known && modes.some((mode) => mode.id === known)) return known;
  return modes.find((mode) => mode.isUnattended === true)?.id;
}

export function attendedMode(provider: string, modes?: ProviderMode[]): string | undefined {
  const known = ATTENDED_MODE[provider];
  if (!modes?.length) return known;
  if (known && modes.some((mode) => mode.id === known)) return known;
  return modes.find((mode) => mode.permissionTier === "safe")?.id;
}

// The modes Paseo lists for a provider, or undefined when it cannot say: the table decides then.
export async function providerModes(
  paseo: PaseoApi,
  provider: string,
): Promise<ProviderMode[] | undefined> {
  try {
    const result = await paseo.providers.listModes(provider);
    return result.error ? undefined : (result.modes as ProviderMode[] | undefined);
  } catch {
    return undefined;
  }
}

export async function resolveUnattendedMode(paseo: PaseoApi, provider: string) {
  return unattendedMode(provider, await providerModes(paseo, provider));
}

export async function resolveAttendedMode(paseo: PaseoApi, provider: string) {
  return attendedMode(provider, await providerModes(paseo, provider));
}

export function roleForProvider(provider: string): ProfileRole | null {
  if (provider === PROFILE_IDS.capitan) return "capitan";
  if (provider === PROFILE_IDS.marinero) return "marinero";
  if (provider === PROFILE_IDS.inspector) return "inspector";
  return null;
}

export function providerFor(settings: CaptainsSettings, role: ProfileRole, model?: string) {
  return `${PROFILE_IDS[role]}/${model ?? settings.roles[role].model}`;
}

function marineroProfile(settings: CaptainsSettings) {
  return {
    extends: settings.roles.marinero.provider,
    label: "Marinero (Capitanes)",
    description: "Perfil del harness para Marineros. Lo mantiene el plugin Capitanes.",
    disallowedTools: [...NO_IN_PROCESS_SUBAGENTS, ...NOT_A_REPORT, ...NO_MERGE, ...NO_PASEO_CLI],
    paseoTools: { disabledTools: MARINERO_PASEO_TOOLS_OFF },
  };
}

// An estación (a connected host) runs only Marineros, so it only needs their profile.
export async function ensureStationProfile(station: PaseoApi, settings: CaptainsSettings) {
  await station.config.patch({ providers: { [PROFILE_IDS.marinero]: marineroProfile(settings) } });
}

export async function ensureProfiles(paseo: PaseoApi, settings: CaptainsSettings) {
  await paseo.config.patch({
    providers: {
      [PROFILE_IDS.capitan]: {
        extends: settings.roles.capitan.provider,
        label: "Capitán (Capitanes)",
        description: "Perfil del harness para Capitanes. Lo mantiene el plugin Capitanes.",
        ...claudeEnv(settings.roles.capitan.provider, capitanEnv(settings)),
        disallowedTools: [...NO_IN_PROCESS_SUBAGENTS, ...NO_MERGE, ...NO_PASEO_CLI],
        // Under the Vigía a native subscription would wake the Capitán twice for every event.
        // list_hosts stays off: stations come from the estaciones tool, filtered by fleet.
        paseoTools: {
          disabledTools: [
            "list_hosts",
            ...(settings.wake.mode === "vigia" ? ["subscribe_agent"] : []),
          ],
        },
      },
      [PROFILE_IDS.marinero]: marineroProfile(settings),
      [PROFILE_IDS.inspector]: {
        extends: settings.roles.inspector.provider,
        label: "Inspector (Capitanes)",
        description: "Perfil del harness para el Inspector. Lo mantiene el plugin Capitanes.",
        ...claudeEnv(settings.roles.inspector.provider, INSPECTOR_ENV),
        disallowedTools: [...NO_IN_PROCESS_SUBAGENTS, ...READ_ONLY],
        paseoTools: { disabledTools: MARINERO_PASEO_TOOLS_OFF },
      },
    },
  });
}
