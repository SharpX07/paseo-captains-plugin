import assert from "node:assert/strict";
import { test } from "node:test";
import {
  answerSummary,
  type Card,
  type CardSpec,
  CardSpecSchema,
  cardIdOf,
  initialResponse,
  replyText,
  validateResponse,
  // @ts-expect-error TS5097: node runs this file directly and needs the extension.
} from "./cards.ts";

const confirm = CardSpecSchema.parse({
  kind: "confirm",
  title: "¿Mergeo la pila?",
  actions: [
    { id: "yes", label: "Sí", primary: true },
    { id: "no", label: "No" },
  ],
});
const choice = CardSpecSchema.parse({
  kind: "choice",
  title: "Rama base",
  options: [
    { id: "main", label: "main" },
    { id: "dev", label: "develop" },
  ],
});
const draft = CardSpecSchema.parse({
  kind: "draft",
  title: "Mensaje al equipo",
  text: "Hola",
  fields: [
    { id: "canal", label: "Canal", kind: "select", options: ["#dev", "#ops"], value: "#dev" },
  ],
});
const card = (spec: CardSpec): Card => ({
  id: "c-0123456789abcdef01234567",
  captainId: "capitan-fork",
  agentId: "a1",
  spec,
  status: "pending",
  response: null,
  createdAt: "2026-12-21T00:00:00Z",
  resolvedAt: null,
});

test("validateResponse: confirm takes only its own actions", () => {
  assert.equal(validateResponse(confirm, { action: "yes" }).action, "yes");
  assert.throws(() => validateResponse(confirm, { action: "maybe" }), /acciones/);
});

test("validateResponse: choice needs one option, from the list", () => {
  assert.deepEqual(validateResponse(choice, { action: "submit", selected: ["dev"] }).selected, [
    "dev",
  ]);
  assert.throws(() => validateResponse(choice, { action: "submit", selected: [] }), /al menos/);
  assert.throws(
    () => validateResponse(choice, { action: "submit", selected: ["main", "dev"] }),
    /una sola/,
  );
  assert.throws(() => validateResponse(choice, { action: "submit", selected: ["x"] }), /no existe/);
});

test("validateResponse: draft keeps its text and checks its fields", () => {
  const start = initialResponse(draft);
  assert.deepEqual(start.values, { canal: "#dev" });
  assert.equal(validateResponse(draft, { ...start, text: "Hola equipo" }).text, "Hola equipo");
  assert.throws(() => validateResponse(draft, { ...start, text: " " }), /vacío/);
  assert.throws(() => validateResponse(draft, { ...start, values: { canal: "#x" } }), /lista/);
});

test("validateResponse: a dismissal carries no answers", () => {
  assert.deepEqual(validateResponse(choice, { action: "dismiss", selected: ["dev"] }).selected, []);
});

test("replyText: what the Capitán reads", () => {
  const chose = replyText(card(choice), {
    action: "submit",
    values: {},
    selected: ["dev"],
    text: "",
  });
  assert.match(chose, /^\[Tarjeta\] Miguel respondió «Rama base»/);
  assert.match(chose, /Eligió: develop/);
  const dismissed = replyText(card(confirm), {
    action: "dismiss",
    values: {},
    selected: [],
    text: "",
  });
  assert.match(dismissed, /No hagas la acción/);
});

test("cardIdOf: reads the id from the tool's output", () => {
  assert.equal(
    cardIdOf({ content: [{ type: "text", text: '{"cardId":"c-0123456789abcdef01234567"}' }] }),
    "c-0123456789abcdef01234567",
  );
  assert.equal(cardIdOf("nada"), null);
});

test("answerSummary: one line for an answered or dismissed card", () => {
  const response = { action: "submit", values: {}, selected: ["dev"], text: "" };
  assert.equal(answerSummary({ ...card(choice), status: "answered", response }), "develop");
  assert.equal(
    answerSummary({ ...card(confirm), status: "dismissed", response: null }),
    "Descartada",
  );
  const yes = { ...response, action: "yes", selected: [] };
  assert.equal(answerSummary({ ...card(confirm), status: "answered", response: yes }), "Sí");
});
