import assert from "node:assert/strict";
import { test } from "node:test";
import {
  findMatches,
  findPosition,
  foldText,
  joinPages,
  // @ts-expect-error TS5097: node runs this file directly and needs the extension.
} from "./find-model.ts";

const rows = [
  { kind: "message", key: "a", text: "Abrí la Acción" },
  { kind: "tools", key: "b" },
  { kind: "event", key: "c", text: "Vigía: accion fallida" },
  { kind: "message", key: "d", text: "nada" },
];

test("findMatches: messages and markers, oldest first, without case or accents", () => {
  assert.equal(foldText("Acción ÑANDÚ"), "accion nandu");
  assert.deepEqual(findMatches(rows, "accion"), ["a", "c"]);
  assert.deepEqual(findMatches(rows, "  "), []);
  assert.deepEqual(findMatches(rows, "zzz"), []);
});

test("findPosition: counted from the oldest", () => {
  assert.equal(findPosition(1, 7, "x"), "2 de 7");
  assert.equal(findPosition(-1, 0, "x"), "Sin coincidencias");
  assert.equal(findPosition(0, 0, ""), "");
});

test("joinPages: earlier pages join the tail; a gap drops them", () => {
  const older = [
    { seqStart: 1, seqEnd: 1 },
    { seqStart: 2, seqEnd: 4 },
  ];
  const tail = [
    { seqStart: 4, seqEnd: 4 },
    { seqStart: 5, seqEnd: 5 },
  ];
  assert.deepEqual(
    joinPages(older, tail)?.map((entry) => entry.seqStart),
    [1, 2, 4, 5],
  );
  assert.equal(joinPages(older, [{ seqStart: 9, seqEnd: 9 }]), null);
  assert.deepEqual(joinPages([], tail), tail);
});
