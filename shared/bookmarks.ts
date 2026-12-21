// Adaptado de paseo-bots (MIT): shared/bookmarks.ts
import { defineSettings } from "@getpaseo/plugin";
import { z } from "zod";

// Saved messages of the Capitán chats. They live in their own settings document on the daemon, so
// every device sees them and saving the plugin's settings never overwrites them. A bookmark keeps a
// reference and a short excerpt; the message itself stays in Paseo's timeline.

export const MAX_BOOKMARKS = 500;
const EXCERPT_CHARS = 200;

export const BookmarkSchema = z.object({
  captainId: z.string().min(1).max(80),
  rowKey: z.string().min(1).max(32),
  from: z.enum(["miguel", "captain"]),
  // The message's timestamp: a rewound timeline that reuses the key is another message.
  at: z.string().max(40),
  excerpt: z.string().max(EXCERPT_CHARS),
  savedAt: z.string().max(40),
});
export type Bookmark = z.infer<typeof BookmarkSchema>;

export const bookmarkSettings = defineSettings({
  id: "captains-bookmarks",
  scope: "host",
  version: 1,
  schema: z.object({ entries: z.array(BookmarkSchema).max(MAX_BOOKMARKS).default([]) }),
});

export function bookmarkKey(bookmark: Pick<Bookmark, "captainId" | "rowKey" | "at">) {
  return `${bookmark.captainId}\u0000${bookmark.rowKey}\u0000${bookmark.at}`;
}

/** The start of a message, for the saved list. Its line breaks stay, for `findNeedle`. */
export function excerptOf(text: string) {
  const body = text.trim();
  return body.length > EXCERPT_CHARS ? `${body.slice(0, EXCERPT_CHARS - 1)}…` : body;
}

/** What find looks for to reach a saved message: its first line, as written. */
export function findNeedle(excerpt: string) {
  const line = excerpt.split("\n").find((item) => item.trim()) ?? "";
  return line.trim().replace(/…$/, "").slice(0, 60);
}

/** The list with `bookmark` saved (newest first) or removed. Throws when the list is full. */
export function setBookmark(current: readonly Bookmark[], bookmark: Bookmark, saved: boolean) {
  const key = bookmarkKey(bookmark);
  const rest = current.filter((entry) => bookmarkKey(entry) !== key);
  if (!saved) return rest;
  if (rest.length >= MAX_BOOKMARKS) {
    throw new Error(`Ya hay ${MAX_BOOKMARKS} mensajes guardados. Quita uno antes de guardar otro.`);
  }
  return [BookmarkSchema.parse(bookmark), ...rest];
}

const fold = (text: string) =>
  text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();

/** A Capitán's bookmarks whose excerpt holds `query`, ignoring case and accents. */
export function searchBookmarks(entries: readonly Bookmark[], captainId: string, query: string) {
  const needle = fold(query.trim());
  return entries.filter(
    (entry) => entry.captainId === captainId && (!needle || fold(entry.excerpt).includes(needle)),
  );
}

/** A message as a Markdown quote to reply under. Never shortened: a quote must be what was said. */
export function quoteMessage(text: string, from: Bookmark["from"]) {
  const body = text.replace(/\r\n?/g, "\n").trim();
  if (!body) return "";
  const lines = body.split("\n").map((line) => (line ? `> ${line}` : ">"));
  return `> ${from === "miguel" ? "Escribiste" : "El Capitán dijo"}:\n${lines.join("\n")}\n\n`;
}
