import assert from "node:assert/strict";
import { test } from "node:test";
// @ts-expect-error TS5097: node runs this file directly and needs the extension.
import { speakableText, speechChunks } from "./speech.ts";

test("speakableText drops code, pictures, link targets and markup", () => {
  const text =
    "## Hecho\n\n- Abrí el [PR](https://x.y/1).\n\n```ts\nconst a = 1;\n```\n**Listo** `npm test`";
  assert.equal(speakableText(text), "Hecho Abrí el PR. Listo npm test");
});

test("speechChunks joins whole sentences up to the chunk size", () => {
  const sentence = `${"palabra ".repeat(10).trim()}.`;
  const chunks = speechChunks(`${sentence} ${sentence} ${sentence}`);
  assert.equal(chunks.length, 2);
  assert.ok(chunks.every((chunk: string) => chunk.length <= 220));
  assert.deepEqual(speechChunks("```\ncódigo\n```"), []);
});
