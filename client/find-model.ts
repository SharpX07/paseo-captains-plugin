// Find in the Capitán's chat. Pure, so the rules are tested.

interface FindableRow {
  kind: string;
  key: string;
  text?: string;
}

interface SeqEntry {
  seqStart: number;
  seqEnd?: number;
}

/** Lowercase, without accents, so "accion" finds "Acción". */
export function foldText(text: string): string {
  return text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();
}

/** The keys of the message and marker rows that contain the query, oldest first. */
export function findMatches(rows: readonly FindableRow[], query: string): string[] {
  const needle = foldText(query.trim());
  if (!needle) return [];
  return rows.flatMap((row) =>
    (row.kind === "message" || row.kind === "event") &&
    typeof row.text === "string" &&
    foldText(row.text).includes(needle)
      ? [row.key]
      : [],
  );
}

/** "3 de 7", counted from the oldest match; empty while nothing is typed. */
export function findPosition(index: number, total: number, query: string): string {
  if (!query.trim()) return "";
  if (total === 0) return "Sin coincidencias";
  return `${index + 1} de ${total}`;
}

/**
 * Earlier pages stuck to the live tail. When the tail moved past them (a gap after many new
 * entries), the earlier pages are dropped: the find bar loads them again if it needs them.
 */
export function joinPages<T extends SeqEntry>(older: readonly T[], tail: readonly T[]): T[] | null {
  if (older.length === 0) return [...tail];
  const first = tail[0];
  if (!first) return [...older];
  const last = older.at(-1);
  if (last && (last.seqEnd ?? last.seqStart) + 1 < first.seqStart) return null;
  return [...older.filter((entry) => entry.seqStart < first.seqStart), ...tail];
}
