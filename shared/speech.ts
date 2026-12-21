// Adaptado de paseo-bots (MIT): shared/speech.ts
import { defineSettings } from "@getpaseo/plugin";
import { z } from "zod";

// Turning a Capitán's reply into what's read aloud, and the voice each Capitán reads with. Voices
// differ per device, so the choice is kept on this device only.

export const voiceSettings = defineSettings({
  id: "captains-voices",
  scope: "device",
  version: 1,
  schema: z.object({ voices: z.record(z.string().max(80), z.string().max(200)).default({}) }),
});

/** Browsers cut long utterances short, so readings go out in pieces of about this many characters. */
const CHUNK_CHARS = 220;

/** A reply's markdown as plain text to read: code blocks, pictures and link targets are left out. */
export function speakableText(markdown: string): string {
  return markdown
    .replace(/```[\s\S]*?(```|$)/g, " ")
    .replace(/`([^`]*)`/g, "$1")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/^\s{0,3}(#{1,6}|>|[-*+]|\d+[.)])\s+/gm, "")
    .replace(/[*_~|#]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** The pieces a reply is read in: whole sentences, joined up to the chunk size. */
export function speechChunks(markdown: string): string[] {
  const chunks: string[] = [];
  let current = "";
  for (const sentence of speakableText(markdown).split(/(?<=[.!?])\s+/)) {
    if (current && current.length + sentence.length + 1 > CHUNK_CHARS) {
      chunks.push(current);
      current = sentence;
    } else current = current ? `${current} ${sentence}` : sentence;
  }
  if (current) chunks.push(current);
  return chunks;
}
