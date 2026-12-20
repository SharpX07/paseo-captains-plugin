import type { PluginServerContext } from "@getpaseo/plugin/server";
import { admitMarinero, admitModel, hostResources } from "./capitania";
import { type Crew, CrewError, type PaseoApi } from "./crew";
import { PROFILE_IDS, roleForProvider } from "./profiles";
import { marineroPrompt } from "./prompts";
import { captainTools, marineroTools } from "./tools";
import type { Vigia } from "./vigia";

const PARENT_AGENT_LABEL = "paseo.parent-agent-id";

// Claude Code's mode for agents nobody watches. Merges and force pushes stay blocked by the
// provider profile's disallowed tools and by branch protection.
const UNATTENDED_MODE: Record<string, string> = { claude: "bypassPermissions" };

export function registerHooks(
  server: PluginServerContext,
  crew: Crew,
  vigia: Vigia,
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
          const settings = await crew.settings();
          const admission = admitMarinero(
            state,
            settings,
            captain.id,
            hostResources(settings.root),
          );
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
          tools: [...request.tools, ...marineroTools(crew, vigia)],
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

    // A turn that ends without a report frees the Marinero's slot; the Vigía hears about it and
    // about failures, then decides whether the Capitán wakes now.
    server.addHook("agent.turn.after", async ({ agent, outcome }, { paseo }) => {
      remember(paseo);
      await crew.recordTurn(paseo, agent.id, agent.metadata);
      const state = await crew.state();
      const marinero = state.marinero(agent.id);
      if (!marinero) return;
      const unreported = marinero.status === "trabajando";
      if (unreported) state.updateMarinero(agent.id, { status: "sin_reporte" });
      if (outcome.kind === "failed") {
        await vigia.observe(marinero, "fallo", outcome.error.message);
      } else if (outcome.kind === "completed" && unreported) {
        await vigia.observe(marinero, "sin_reporte", "revisa con inspect_marinero qué hizo");
      }
      await vigia.flush(paseo, marinero.captainId);
    }),

    server.addHook("agent.permission.before", async ({ agent, request }, { paseo }) => {
      remember(paseo);
      const marinero = (await crew.state()).marinero(agent.id);
      if (!marinero) return;
      const what = request.title ?? request.description ?? request.name;
      await vigia.observe(marinero, "permiso", `${what} (respóndelo o cancélalo)`);
      await vigia.flush(paseo, marinero.captainId);
    }),
  ];
  return () => {
    for (const remove of removers) remove();
  };
}
