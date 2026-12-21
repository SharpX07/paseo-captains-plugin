import { type AgentToolDefinition, defineAgentTool } from "@getpaseo/plugin/server";
import { z } from "zod";
import type { ContractBody } from "./contracts";
import { type Crew, CrewError, type PaseoApi } from "./crew";
import { rfcSchema } from "./rfc";
import { ASK_KINDS, type AskKind, TICKET_STATUSES, type TicketStatus } from "./state";

// Merge orders, routing and RFC decisions have their own flows.
const HUMAN_ASK_KINDS = ASK_KINDS.filter(
  (kind): kind is Exclude<AskKind, "merge" | "ruteo" | "rfc"> =>
    kind !== "merge" && kind !== "ruteo" && kind !== "rfc",
) as [
  Exclude<AskKind, "merge" | "ruteo" | "rfc">,
  ...Exclude<AskKind, "merge" | "ruteo" | "rfc">[],
];

// mergeando belongs to the harness: only Miguel's merge order starts it.
const CAPTAIN_STATUSES = TICKET_STATUSES.filter(
  (status): status is Exclude<TicketStatus, "mergeando"> => status !== "mergeando",
) as [Exclude<TicketStatus, "mergeando">, ...Exclude<TicketStatus, "mergeando">[]];
const REPORT_STATUS = {
  done: "hecho",
  blocked: "bloqueado",
  change_request: "cambio_contrato",
} as const;
import type { Vigia } from "./vigia";

const MESSAGES_IN_INSPECTION = 12;

const contractFields = {
  scope: z.object({
    allow: z
      .array(z.string())
      .min(1)
      .describe(
        "Globs que el trabajo puede tocar. owner/repo:glob vale solo en ese repo; un glob sin prefijo vale en cualquiera",
      ),
    deny: z
      .array(z.string())
      .default([])
      .describe("Globs que no puede tocar, con o sin prefijo owner/repo:"),
  }),
  interfaces: z.array(z.string()).default([]).describe("Firmas públicas que se crean o cambian"),
  acceptance: z.array(z.string()).min(1).describe("Criterios de aceptación verificables"),
  tests: z.array(z.string()).default([]).describe("Tests que deben existir y pasar"),
};

function bodyOf(input: {
  scope: { allow: string[]; deny: string[] };
  interfaces: string[];
  acceptance: string[];
  tests: string[];
}): ContractBody {
  return {
    scope: input.scope,
    interfaces: input.interfaces,
    acceptance: input.acceptance,
    tests: input.tests,
  };
}
const MESSAGE_CHARS = 1500;

function amendmentReply(result: {
  relative: string;
  version: number;
  notified: string[];
  idle: string[];
  failed: string[];
}) {
  const lines = [
    `Congelado ${result.relative} (v${result.version}); el motivo y el diff quedan en el CHANGELOG.md del ticket.`,
  ];
  lines.push(
    result.notified.length > 0
      ? `Avisé a los Marineros que trabajan en el ticket: ${result.notified.join(", ")}.`
      : "Ningún Marinero trabaja ahora en el ticket.",
  );
  if (result.idle.length > 0) {
    lines.push(
      `No avisé a los que están parados: ${result.idle.join(", ")}. Escríbeles o relánzalos si deben trabajar sobre v${result.version}.`,
    );
  }
  if (result.failed.length > 0) {
    lines.push(`No pude avisar a ${result.failed.join(", ")}: escríbeles tú.`);
  }
  return lines.join("\n");
}

function contractAmendTool(crew: Crew, name: "contract_amend" | "contract_propose") {
  return defineAgentTool({
    name,
    title: "Enmendar contrato",
    description:
      "Congela al instante la versión siguiente del contrato de un ticket tuyo y anota el motivo y el diff en contracts/<ticket>/CHANGELOG.md. Pasa el contrato completo como queda. El harness avisa a los Marineros del ticket que están trabajando y te lista los parados.",
    input: z.object({
      ticket: z.string().min(1),
      reason: z.string().min(1).describe("Por qué el contrato vigente no alcanza, en español"),
      ...contractFields,
    }),
    async execute(input, { agent, paseo }) {
      try {
        const captain = await captainOf(crew, agent.id);
        await requireOwnTicket(crew, captain.id, input.ticket);
        const result = await crew.amendContract(paseo, {
          captain,
          ticketId: input.ticket,
          body: bodyOf(input),
          reason: input.reason,
        });
        return { text: amendmentReply(result) };
      } catch (error) {
        return failure(error);
      }
    },
  });
}

function failure(error: unknown) {
  return { isError: true, text: error instanceof Error ? error.message : String(error) };
}

async function captainOf(crew: Crew, agentId: string) {
  const captain = (await crew.state()).captainByAgent(agentId);
  if (!captain) throw new CrewError("Esta herramienta es solo para Capitanes");
  return captain;
}

async function requireOwnTicket(crew: Crew, captainId: string, ticketId: string) {
  const ticket = (await crew.state()).ticket(ticketId);
  if (!ticket) throw new CrewError(`No existe el ticket ${ticketId}`);
  if (ticket.captainId !== captainId) throw new CrewError(`El ticket ${ticketId} no es tuyo`);
  return ticket;
}

// Header, the last messages and the Bodega paths: enough to judge a Marinero without reading its
// whole history into the Capitán's context.
async function inspectMarinero(crew: Crew, paseo: PaseoApi, captainId: string, agentId: string) {
  const marinero = (await crew.state()).marinero(agentId);
  if (!marinero) throw new CrewError(`${agentId} no es un Marinero del harness`);
  if (marinero.captainId !== captainId) throw new CrewError(`${agentId} no es tu Marinero`);
  const api = marinero.serverId ? await crew.stations.api(paseo, marinero.serverId) : paseo;
  const ref = api.agents.ref(agentId);
  await ref.refresh().catch(() => null);
  const page = await ref.timeline.refetch({ direction: "tail", limit: 80 });
  const messages = page.entries
    .map((entry) => entry.item)
    .filter((item) => item.type === "user_message" || item.type === "assistant_message")
    .slice(-MESSAGES_IN_INSPECTION)
    .map((item) => {
      const who = item.type === "user_message" ? "→" : "←";
      const text =
        item.text.length > MESSAGE_CHARS ? `${item.text.slice(0, MESSAGE_CHARS)}…` : item.text;
      return `${who} ${text}`;
    });
  return [
    `Marinero ${marinero.agentId} · ${marinero.title ?? "sin título"}${marinero.serverId ? ` · estación ${marinero.serverId}` : ""}`,
    `Ticket: ${marinero.ticketId ?? "ninguno"} · estado del harness: ${marinero.status} · agente: ${ref.status ?? "desconocido"}`,
    `Rama: ${marinero.branch ?? "sin reportar"}`,
    `Resumen: ${marinero.summary ?? "sin reporte"}`,
    `Bodega: ${marinero.bodegaDir}`,
    `Evidencia: ${marinero.evidence.length > 0 ? marinero.evidence.join(", ") : "ninguna"}`,
    "",
    `Últimos ${messages.length} mensajes:`,
    ...messages,
  ].join("\n");
}

export function captainTools(crew: Crew): AgentToolDefinition[] {
  return [
    defineAgentTool({
      name: "bitacora_write",
      title: "Escribir en la Bitácora",
      description:
        "Reemplaza tu plan.md, tu rules.md o el digest.md de tu dominio en la Bitácora y lo commitea. Pasa el archivo completo.",
      input: z.object({
        file: z.enum(["plan", "rules", "digest"]),
        content: z.string().min(1).describe("Contenido completo del archivo, en Markdown"),
      }),
      async execute({ file, content }, { agent }) {
        try {
          const captain = await captainOf(crew, agent.id);
          const result = await crew.writeCaptainFile(captain, file, content);
          return { text: `Guardado ${result.relative} (${result.head ?? "sin cambios"})` };
        } catch (error) {
          return failure(error);
        }
      },
    }),
    defineAgentTool({
      name: "contract_freeze",
      title: "Congelar contrato",
      description:
        "Congela la v1 del contrato de un ticket como contracts/<ticket>/contract.v1.json y abre su CHANGELOG.md. Para cambiar un contrato congelado usa contract_amend.",
      input: z.object({ ticket: z.string().min(1), ...contractFields }),
      async execute(input, { agent }) {
        try {
          const captain = await captainOf(crew, agent.id);
          await requireOwnTicket(crew, captain.id, input.ticket);
          const result = await crew.freezeContract({
            captain,
            ticketId: input.ticket,
            body: bodyOf(input),
          });
          return { text: `Congelado ${result.relative} (v${result.version})` };
        } catch (error) {
          return failure(error);
        }
      },
    }),
    contractAmendTool(crew, "contract_amend"),
    // COMPAT(contract_propose): added with contract_amend, remove after 2027-03-01. Capitanes
    // started before the rename still call the old name; it now amends at once too.
    contractAmendTool(crew, "contract_propose"),
    defineAgentTool({
      name: "ask_human",
      title: "Preguntar a Miguel",
      description:
        "Deja una pregunta estructurada en el Buzón de Miguel. Termina el turno después: la respuesta llega como un mensaje que empieza con [Buzón].",
      input: z.object({
        ticket: z.string().optional(),
        kind: z.enum(HUMAN_ASK_KINDS),
        question: z
          .string()
          .min(1)
          .describe("Pregunta en español, que se entienda sin más contexto"),
        context: z
          .string()
          .optional()
          .describe("Lo mínimo para decidir: qué cambia y qué arriesga"),
        options: z.array(z.string().min(1)).min(2).max(5),
        recommendation: z.string().optional().describe("La opción que recomiendas y por qué"),
        default_option: z
          .string()
          .optional()
          .describe("Qué se aplica si vence sin respuesta. Solo para decisiones reversibles."),
        urgent: z.boolean().default(false).describe("true solo si el trabajo está parado"),
        expires_in_minutes: z.number().int().min(5).max(10_080).optional(),
      }),
      async execute(input, { agent }) {
        try {
          const captain = await captainOf(crew, agent.id);
          if (input.ticket) await requireOwnTicket(crew, captain.id, input.ticket);
          if (input.default_option && !input.options.includes(input.default_option)) {
            throw new CrewError("default_option tiene que ser una de las opciones");
          }
          const ask = await crew.openAsk({
            captain,
            ticketId: input.ticket ?? null,
            kind: input.kind,
            question: input.question,
            context: input.context ?? null,
            options: input.options,
            recommendation: input.recommendation ?? null,
            defaultOption: input.default_option ?? null,
            urgent: input.urgent,
            expiresInMinutes: input.expires_in_minutes ?? null,
          });
          return {
            text: `Pregunta ${ask.id} en el Buzón. Termina el turno; la respuesta te llegará.`,
          };
        } catch (error) {
          return failure(error);
        }
      },
    }),
    defineAgentTool({
      name: "inspect_marinero",
      title: "Inspeccionar Marinero",
      description:
        "Lectura acotada de uno de tus Marineros: cabecera (tarea, estado, rama), últimos 12 mensajes y rutas de su Bodega.",
      input: z.object({ agent_id: z.string().min(1) }),
      async execute({ agent_id }, { agent, paseo }) {
        try {
          const captain = await captainOf(crew, agent.id);
          return { text: await inspectMarinero(crew, paseo, captain.id, agent_id) };
        } catch (error) {
          return failure(error);
        }
      },
    }),
    defineAgentTool({
      name: "estaciones",
      title: "Ver estaciones",
      description:
        "Lista las estaciones en línea (otras máquinas conectadas a Paseo donde puedes lanzar Marineros) con sus Marineros trabajando y su límite.",
      input: z.object({}),
      async execute(_input, { agent, paseo }) {
        try {
          await captainOf(crew, agent.id);
          const stations = await crew.stations.list(paseo);
          if (stations.length === 0) return { text: "No hay estaciones en línea." };
          return {
            text: stations
              .map(
                (station) =>
                  `- ${station.label} (${station.serverId}): ${station.busy}/${station.maxMarineros} Marineros trabajando${station.root ? `; repos en ${station.root}` : ""}`,
              )
              .join("\n"),
          };
        } catch (error) {
          return failure(error);
        }
      },
    }),
    defineAgentTool({
      name: "marinero_estacion",
      title: "Lanzar un Marinero en una estación",
      description:
        "Lanza un Marinero en una estación, en un worktree del repo que elijas que el harness crea ahí. Te aviso cuando termine o se bloquee. La tarea es el initialPrompt completo: objetivo, alcance, criterios, tests. El Marinero no ve la Bodega: pídele que haga push de su rama.",
      input: z.object({
        ticket: z.string().optional().describe("Tu ticket para este trabajo"),
        repo: z
          .string()
          .min(1)
          .describe(
            "Repo en que trabaja: owner/repo (su clon en la carpeta de repos de la estación) o la ruta del clon en la estación",
          ),
        title: z.string().min(1),
        task: z.string().min(1).describe("La tarea completa para el Marinero"),
        branch: z.string().min(1).describe("Rama de trabajo"),
        existing_branch: z
          .boolean()
          .default(false)
          .describe("true para trabajar en una rama que ya existe en el remoto"),
        base: z
          .string()
          .optional()
          .describe("Rama base de una rama nueva; por defecto la del repo"),
        station: z
          .string()
          .optional()
          .describe("serverId o nombre; por defecto la con más espacio"),
        model: z.string().optional(),
      }),
      async execute(input, { agent, paseo }) {
        try {
          const captain = await captainOf(crew, agent.id);
          if (input.ticket) await requireOwnTicket(crew, captain.id, input.ticket);
          const result = await crew.stations.launch(paseo, captain, {
            station: input.station ?? null,
            ticketId: input.ticket ?? null,
            repo: input.repo,
            title: input.title,
            task: input.task,
            branch: input.branch,
            base: input.base ?? null,
            existingBranch: input.existing_branch,
            model: input.model ?? null,
          });
          return {
            text: `Marinero ${result.marinero.agentId} trabajando en la estación ${result.station.label}, en ${result.cwd ?? "su worktree"}. Te aviso cuando termine; termina tu turno si no tienes otra cosa que hacer.`,
          };
        } catch (error) {
          return failure(error);
        }
      },
    }),
    defineAgentTool({
      name: "marinero_estacion_enviar",
      title: "Escribir a un Marinero de una estación",
      description:
        "Manda una corrección o una tarea nueva a uno de tus Marineros de una estación. Te aviso cuando termine ese turno.",
      input: z.object({
        agent_id: z.string().min(1),
        text: z.string().min(1),
        ticket: z.string().optional().describe("Si lo pasas a otro ticket tuyo"),
      }),
      async execute(input, { agent, paseo }) {
        try {
          const captain = await captainOf(crew, agent.id);
          if (input.ticket) await requireOwnTicket(crew, captain.id, input.ticket);
          await crew.stations.send(paseo, captain, input.agent_id, input.text, input.ticket);
          return { text: "Enviado. Te aviso cuando termine ese turno." };
        } catch (error) {
          return failure(error);
        }
      },
    }),
    defineAgentTool({
      name: "dependency_request",
      title: "Pedir un cambio a otro Capitán",
      description:
        "Cuando uno de tus tickets necesita un cambio en el dominio de otro Capitán, le abre un ticket con el cambio exacto. Te aviso cuando ese ticket se cierre. No converses con otros Capitanes por otra vía.",
      input: z.object({
        ticket: z.string().min(1).describe("Tu ticket que necesita el cambio"),
        captain: z.string().min(1).describe("Id del Capitán dueño del dominio"),
        id: z
          .string()
          .regex(/^[A-Za-z0-9][A-Za-z0-9_-]*$/)
          .describe("Id del ticket nuevo"),
        title: z.string().min(1),
        body: z
          .string()
          .min(1)
          .describe("El cambio exacto: interfaz, comportamiento y criterios de aceptación"),
      }),
      async execute(input, { agent, paseo }) {
        try {
          const captain = await captainOf(crew, agent.id);
          const ticket = await requireOwnTicket(crew, captain.id, input.ticket);
          const result = await crew.dependencyRequest(paseo, {
            from: captain,
            ticket,
            to: input.captain,
            id: input.id,
            title: input.title,
            body: input.body,
          });
          return {
            text: result.created
              ? `Abrí ${result.ticket.id} para ${input.captain}. Te aviso cuando se cierre; mientras, sigue con lo que no dependa de eso o marca tu ticket bloqueado.`
              : `${result.ticket.id} ya existía (${result.ticket.status}).`,
          };
        } catch (error) {
          return failure(error);
        }
      },
    }),
    defineAgentTool({
      name: "ticket_create",
      title: "Crear un ticket propio",
      description:
        "Registra como ticket tuyo una tarea que Miguel te pide directamente en el chat y que no tiene ticket. Queda asignado a ti. Hazlo antes de congelar el contrato o lanzar Marineros: sin ticket, tus Marineros no pueden reportar. Para trabajo de otro dominio usa dependency_request.",
      input: z.object({
        id: z
          .string()
          .regex(/^[A-Za-z0-9][A-Za-z0-9_-]*$/)
          .describe("Id del ticket nuevo"),
        title: z.string().min(1),
        body: z.string().min(1).describe("La tarea y sus criterios de aceptación"),
        kind: z.enum(["ticket", "spike"]).default("ticket"),
      }),
      async execute(input, { agent, paseo }) {
        try {
          const captain = await captainOf(crew, agent.id);
          const result = await crew.createTicket(paseo, {
            captainId: captain.id,
            labels: [],
            id: input.id,
            title: input.title,
            body: input.body,
            kind: input.kind,
            source: "capitan",
            selfFiled: true,
          });
          return {
            text: `Creé el ticket ${result.ticket.id}, asignado a ti. Úsalo en contract_freeze, en la etiqueta captains.ticket de tus Marineros y en ticket_update.`,
          };
        } catch (error) {
          return failure(error);
        }
      },
    }),
    defineAgentTool({
      name: "rfc_submit",
      title: "Entregar RFC",
      description:
        "Entrega el RFC de un spike: opciones con pros y contras, tu recomendación y los tickets en que se divide cada opción. Lo guarda en la Bitácora y pide a Miguel que elija una opción en el Buzón. Termina el turno después.",
      input: z.object({ ticket: z.string().min(1), ...rfcSchema.shape }),
      async execute({ ticket: ticketId, ...rfc }, { agent }) {
        try {
          const captain = await captainOf(crew, agent.id);
          const ticket = await requireOwnTicket(crew, captain.id, ticketId);
          const result = await crew.submitRfc({ captain, ticket, rfc });
          return {
            text: `RFC guardado en ${result.relative}. Miguel elige en el Buzón (${result.ask.id}); te aviso con su decisión.`,
          };
        } catch (error) {
          return failure(error);
        }
      },
    }),
    defineAgentTool({
      name: "ticket_update",
      title: "Actualizar ticket",
      description:
        "Marca el estado de uno de tus tickets. Con pr_abierto pasa las URLs de los PRs en orden de merge: el harness los manda al Inspector y, si aprueba, pide a Miguel la orden de merge. Con hecho o descartado cierras el ticket: el harness archiva sus Marineros y libera sus worktrees, salvo los Marineros que pases en keep.",
      input: z.object({
        ticket: z.string().min(1),
        status: z.enum(CAPTAIN_STATUSES),
        summary: z.string().min(1).describe("Una o dos frases en español sobre dónde está"),
        prs: z.array(z.object({ url: z.string().url(), title: z.string().optional() })).optional(),
        keep: z
          .array(z.string().min(1))
          .default([])
          .describe(
            "Solo con hecho o descartado: agent_id de los Marineros del ticket que conservas, por ejemplo para pasarlos a otro ticket. Su worktree queda con ellos.",
          ),
      }),
      async execute(input, { agent, paseo }) {
        try {
          const captain = await captainOf(crew, agent.id);
          const before = await requireOwnTicket(crew, captain.id, input.ticket);
          if (input.status === "pr_abierto" && !input.prs?.length) {
            throw new CrewError("Con pr_abierto pasa al menos un PR en prs");
          }
          const state = await crew.state();
          const ticket = state.updateTicket(input.ticket, {
            status: input.status,
            summary: input.summary,
            prs: input.prs,
          });
          if (ticket && input.status === "pr_abierto") {
            if (!(await crew.settings()).verification.inspector) {
              await crew.requestMerge(captain, ticket);
              return {
                text: `Ticket ${input.ticket}: pr_abierto. Pedí a Miguel la orden de merge en el Buzón; te aviso cuando responda.`,
              };
            }
            const inspection = await crew.inspector.start(paseo, ticket);
            return {
              text: `Ticket ${input.ticket}: verificando. El Inspector revisa la ronda ${inspection.round} cuando la CI esté en verde; te aviso con su veredicto. No toques las ramas mientras tanto.`,
            };
          }
          if (input.status === "hecho" || input.status === "descartado") {
            if (before.status !== "hecho" && before.status !== "descartado") {
              await crew.ticketEnded(paseo, input.ticket);
            }
            const released = await crew.releaseCrew(paseo, input.ticket, input.keep);
            const kept = input.keep.length > 0 ? ` Conservé: ${input.keep.join(", ")}.` : "";
            return {
              text: released
                ? `Ticket ${input.ticket}: ${input.status}. Archivé sus Marineros y liberé sus worktrees.${kept}`
                : `Ticket ${input.ticket}: ${input.status}. No pude alcanzar algún host para archivar todo; vuelve a cerrarlo con ticket_update cuando la estación esté en línea.${kept}`,
            };
          }
          return { text: `Ticket ${input.ticket}: ${input.status}` };
        } catch (error) {
          return failure(error);
        }
      },
    }),
  ];
}

export function marineroTools(crew: Crew, vigia: Vigia): AgentToolDefinition[] {
  return [
    defineAgentTool({
      name: "report",
      title: "Reportar al Capitán",
      description:
        "Reporta tu estado al final de cada turno. La evidencia son rutas que existen, normalmente dentro de tu carpeta de la Bodega.",
      input: z.object({
        status: z.enum(["done", "blocked", "change_request"]),
        ticket: z
          .string()
          .optional()
          .describe("El ticket de este trabajo, si tu Capitán te pasó a otro ticket"),
        summary: z.string().min(1).describe("Qué hiciste o qué necesitas, en español, breve"),
        branch: z.string().optional().describe("Rama donde está el trabajo, si la hay"),
        // Haiku sometimes sends one path as a plain string.
        evidence: z
          .union([z.string().min(1), z.array(z.string().min(1))])
          .default([])
          .describe("Rutas absolutas de evidencia"),
      }),
      async execute(raw, { agent }) {
        try {
          const input = {
            ...raw,
            evidence: typeof raw.evidence === "string" ? [raw.evidence] : raw.evidence,
          };
          const marinero = (await crew.state()).marinero(agent.id);
          if (!marinero) throw new CrewError("Esta herramienta es solo para Marineros");
          if (input.status === "done" && input.evidence.length === 0) {
            throw new CrewError("Con done pasa al menos una ruta de evidencia");
          }
          const status = REPORT_STATUS[input.status];
          if (input.ticket && input.ticket !== marinero.ticketId) {
            const ticket = (await crew.state()).ticket(input.ticket);
            if (!ticket || ticket.captainId !== marinero.captainId) {
              throw new CrewError(`${input.ticket} no es un ticket de tu Capitán`);
            }
          }
          await crew.report({
            marinero,
            ticketId: input.ticket ?? null,
            status,
            summary: input.summary,
            branch: input.branch ?? null,
            evidence: input.evidence,
          });
          const details = [
            input.summary,
            input.branch ? `rama ${input.branch}` : null,
            input.evidence.length > 0 ? `evidencia: ${input.evidence.join(", ")}` : null,
          ].filter(Boolean);
          await vigia.observe(marinero, status, details.join("; "));
          return { text: "Reporte guardado. Termina el turno: tu Capitán recibe el aviso." };
        } catch (error) {
          return failure(error);
        }
      },
    }),
  ];
}
