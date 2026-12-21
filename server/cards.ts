// Adaptado de paseo-bots (MIT): server/interactions.ts and server/tools/interactions.ts
import { randomBytes } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { type AgentToolDefinition, defineAgentTool } from "@getpaseo/plugin/server";
import { z } from "zod";
import {
  type Card,
  CardIdSchema,
  CardSchema,
  CardSpecSchema,
  replyText,
  validateResponse,
} from "../shared/cards";
import type { Crew, PaseoApi } from "./crew";

// Card state lives apart from the timeline, one JSON file per card under <root>/cards, written by
// tmp + rename. The chat reads it by the id the show_card call returned.
export class Cards {
  private readonly locks = new Map<string, Promise<unknown>>();

  constructor(private readonly root: () => Promise<string>) {}

  private async file(id: string) {
    return path.join(await this.root(), "cards", `${CardIdSchema.parse(id)}.json`);
  }

  // Changes to one card run one after another.
  private exclusive<T>(id: string, work: () => Promise<T>): Promise<T> {
    const next = (this.locks.get(id) ?? Promise.resolve()).catch(() => undefined).then(work);
    this.locks.set(id, next);
    void next
      .finally(() => {
        if (this.locks.get(id) === next) this.locks.delete(id);
      })
      .catch(() => undefined);
    return next;
  }

  async get(id: string): Promise<Card | null> {
    try {
      return CardSchema.parse(JSON.parse(await readFile(await this.file(id), "utf8")));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw error;
    }
  }

  private async save(card: Card) {
    const file = await this.file(card.id);
    await mkdir(path.dirname(file), { recursive: true });
    const temp = `${file}.${process.pid}.tmp`;
    await writeFile(temp, JSON.stringify(card), "utf8");
    await rename(temp, file);
  }

  async create(input: { captainId: string; agentId: string; spec: unknown }): Promise<Card> {
    const card: Card = {
      id: `c-${randomBytes(12).toString("hex")}`,
      captainId: input.captainId,
      agentId: input.agentId,
      spec: CardSpecSchema.parse(input.spec),
      status: "pending",
      response: null,
      createdAt: new Date().toISOString(),
      resolvedAt: null,
    };
    await this.save(card);
    return card;
  }

  // Miguel's answer: checked against the stored card, saved, then sent to the Capitán. A send that
  // fails leaves the card pending so Miguel can answer again.
  respond(paseo: PaseoApi, id: string, input: unknown): Promise<Card> {
    return this.exclusive(id, async () => {
      const card = await this.get(id);
      if (!card) throw new Error("Esa tarjeta ya no existe.");
      if (card.status !== "pending") throw new Error("Esa tarjeta ya tiene respuesta.");
      const response = validateResponse(card.spec, input);
      await paseo.agents
        .ref(card.agentId)
        .send(replyText(card, response), { activeTurnBehavior: "queue" });
      const answered: Card = {
        ...card,
        status: response.action === "dismiss" ? "dismissed" : "answered",
        response,
        resolvedAt: new Date().toISOString(),
      };
      await this.save(answered);
      return answered;
    });
  }
}

export function cardTools(crew: Crew, cards: Cards): AgentToolDefinition[] {
  return [
    defineAgentTool({
      name: "show_card",
      title: "Mostrar una tarjeta",
      description:
        "Muestra una tarjeta interactiva en tu chat con Miguel: confirmar una acción con vista previa (confirm), elegir opciones (choice), llenar un formulario corto (form) o revisar y editar un borrador (draft). La respuesta llega como un mensaje que empieza con [Tarjeta]. La tarjeta no hace la acción: termina el turno y espera. Nunca pidas contraseñas ni tokens.",
      input: z.object({ card: CardSpecSchema }),
      async execute(input, { agent }) {
        try {
          const captain = (await crew.state()).captainByAgent(agent.id);
          if (!captain) throw new Error("show_card es solo para Capitanes");
          const card = await cards.create({
            captainId: captain.id,
            agentId: agent.id,
            spec: input.card,
          });
          return {
            text: JSON.stringify({
              cardId: card.id,
              status: card.status,
              instruction: "La tarjeta está en el chat. Termina el turno y espera la respuesta.",
            }),
          };
        } catch (error) {
          return { isError: true, text: error instanceof Error ? error.message : String(error) };
        }
      },
    }),
  ];
}
