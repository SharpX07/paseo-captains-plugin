import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";

// The composer text Miguel has typed for each Capitán and not sent yet. A plugin client has no
// storage of its own, so the daemon keeps it: one JSON file under the harness root, written by
// tmp + rename so a crash never leaves half a file. Kept apart from the SQLite state on purpose.

const CAPTAIN_ID = /^[a-z0-9][a-z0-9-]*$/;

function fileOf(root: string) {
  return path.join(root, "drafts.json");
}

function assertCaptain(captainId: string) {
  if (!CAPTAIN_ID.test(captainId)) throw new Error("El Capitán del borrador no es válido.");
}

async function load(root: string): Promise<Record<string, string>> {
  let raw: string;
  try {
    raw = await readFile(fileOf(root), "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return {};
    throw error;
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    return Object.fromEntries(
      Object.entries(parsed).filter((entry): entry is [string, string] => {
        return typeof entry[1] === "string";
      }),
    );
  } catch {
    // A file that does not parse holds nothing worth blocking a new draft for.
    return {};
  }
}

async function save(root: string, drafts: Record<string, string>) {
  const file = fileOf(root);
  const temp = `${file}.${process.pid}.tmp`;
  await mkdir(root, { recursive: true });
  await writeFile(temp, JSON.stringify(drafts), "utf8");
  await rename(temp, file);
}

// Writes run one after another: each is a read-modify-write of the same file.
let writes: Promise<unknown> = Promise.resolve();

export async function readDraft(root: string, captainId: string): Promise<string> {
  assertCaptain(captainId);
  await writes.catch(() => undefined);
  return (await load(root))[captainId] ?? "";
}

/** Saves the draft; an empty text deletes it, so sending leaves nothing behind. */
export async function writeDraft(root: string, captainId: string, text: string): Promise<void> {
  assertCaptain(captainId);
  const run = async () => {
    const drafts = await load(root);
    if (text === "") delete drafts[captainId];
    else drafts[captainId] = text;
    await save(root, drafts);
  };
  const next = writes.catch(() => undefined).then(run);
  writes = next;
  await next;
}
