import type { PluginServerContext } from "@getpaseo/plugin/server";
import { admitMarinero, admitModel } from "./capitania";
import { type Crew, CrewError, type PaseoApi } from "./crew";
import { PROFILE_IDS, roleForProvider } from "./profiles";
import { marineroPrompt } from "./prompts";
import { captainTools, marineroTools } from "./tools";

const PARENT_AGENT_LABEL = "paseo.parent-agent-id";

// Claude Code's mode for agents nobody watches. Merges and force pushes stay blocked by the
// provider profile's disallowed tools and by branch protection.
const UNATTENDED_MODE: Record<string, string> = { claude: "bypassPermissions" };

export function registerHooks(
  server: PluginServerContext,
  crew: Crew,
  remember: (paseo: PaseoApi) => void,
) {
  const removers = [
    server.addHook("agent.create.before", async ({ request }, { paseo }) => {
      remember(paseo);
      const role = roleForProvider(request.config.provider);
      if (!role) return undefined;
      const settings = await crew.settings();
      if (role === "marinero") {
        const admission = admitModel(settings, request.config.model ?? undefined);
        if (!admission.ok) throw new CrewError(admission.reason ?? "Modelo no permitido");
      }
      const mode = UNATTENDED_MODE[settings.roles[role].provider];
      return {
        ...request,
        config: mode ? { ...request.config, modeId: mode } : request.config,
        metadata: {
          ...request.metadata,
          captains: { ...(request.metadata?.captains as object | undefined), role },
        },
      };
    }),

    server.addHook("agent.open.before", async ({ request }, { paseo }) => {
      remember(paseo);
      if (request.purpose === "history") return undefined;
      const state = await crew.state();
      const role = roleForProvider(request.provider);
      const parentId = request.labels[PARENT_AGENT_LABEL];
      const parentCaptain = parentId ? state.captainByAgent(parentId) : null;

      if (role === "capitan") {
        const captainId = request.labels["captains.captain"];
        const captain =
          state.captainByAgent(request.agentId) ?? (captainId ? state.captain(captainId) : null);
        if (!captain) return undefined;
        return {
          ...request,
          appendSystemPrompt: [
            ...(request.appendSystemPrompt ?? []),
            await crew.captainPromptFor(captain),
          ],
          tools: [...request.tools, ...captainTools(crew)],
        };
      }

      if (role === "marinero") {
        const known = state.marinero(request.agentId);
        const captain = known ? state.captain(known.captainId) : parentCaptain;
        if (!captain) {
          throw new CrewError(
            "Un Marinero lo lanza un Capitán con create_agent, como subagente suyo (sin detached).",
          );
        }
        if (!known && request.reason === "create") {
          const admission = admitMarinero(state, await crew.settings(), captain.id);
          if (!admission.ok) {
            if (admission.budget) crew.notifyBudget(captain, admission.reason ?? "");
            throw new CrewError(`Capitanía: ${admission.reason}`);
          }
        }
        const marinero =
          known ??
          (await crew.enlistMarinero({
            agentId: request.agentId,
            captain,
            ticketId: request.labels["captains.ticket"] ?? null,
            title: request.title,
          }));
        return {
          ...request,
          env: { ...request.env, CAPTAINS_BODEGA: marinero.bodegaDir },
          appendSystemPrompt: [
            ...(request.appendSystemPrompt ?? []),
            marineroPrompt({
              captainId: captain.id,
              ticketId: marinero.ticketId,
              bodegaDir: marinero.bodegaDir,
            }),
          ],
          tools: [...request.tools, ...marineroTools(crew)],
        };
      }

      // A Capitán's subagent on any other provider would skip the Marinero profile's limits.
      if (parentCaptain && request.reason === "create") {
        throw new CrewError(
          `Los Marineros usan el provider ${PROFILE_IDS.marinero}/<modelo>. Vuelve a lanzarlo con ese provider.`,
        );
      }
      return undefined;
    }),

    server.addHook("agent.archive.after", async ({ agent, archivedAt }) => {
      const state = await crew.state();
      if (state.marinero(agent.id)) state.archiveMarinero(agent.id, archivedAt);
    }),

    // A Marinero its Capitán writes to again is working again.
    server.addHook("agent.turn.before", async ({ agent }) => {
      const state = await crew.state();
      const marinero = state.marinero(agent.id);
      if (marinero && marinero.status !== "trabajando") {
        state.updateMarinero(agent.id, { status: "trabajando" });
      }
    }),

    server.addHook("agent.turn.after", async ({ agent }, { paseo }) => {
      remember(paseo);
      await crew.recordTurn(paseo, agent.id);
    }),
  ];
  return () => {
    for (const remove of removers) remove();
  };
}
