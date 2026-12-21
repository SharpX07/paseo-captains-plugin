import { randomBytes } from "node:crypto";
import { mkdir, readFile, realpath, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  decodeUpload,
  imageTypeOf,
  MAX_ATTACHMENT_BYTES,
  shortAttachmentName,
  tooLargeMessage,
} from "../shared/attachments";

const NAME_LIMIT = 100;
const CAPTAIN_ID = /^[a-z0-9][a-z0-9-]*$/;

export interface SavedAttachment {
  path: string;
  name: string;
  size: number;
}

/** A file name that cannot leave its folder: no separators, no leading dots, bounded length. */
export function sanitizeName(raw: string): string {
  const base = raw.split(/[\\/]/).pop() ?? "";
  const cleaned = base
    .normalize("NFC")
    .replace(/[^\p{L}\p{N}._-]+/gu, "-")
    .replace(/^[.-]+/, "")
    .replace(/-+$/, "");
  if (!cleaned) return "archivo";
  if (cleaned.length <= NAME_LIMIT) return cleaned;
  const ext = path.extname(cleaned).slice(0, 12);
  return cleaned.slice(0, NAME_LIMIT - ext.length) + ext;
}

function stamp(now: Date) {
  return now
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d+Z$/, "")
    .replace("T", "-");
}

/** Saves an upload under <root>/attachments/<captainId>/ and returns where it landed. */
export async function saveAttachment(
  root: string,
  frame: Uint8Array,
  now: Date = new Date(),
  salt: () => string = () => randomBytes(3).toString("hex"),
): Promise<SavedAttachment> {
  const { header, bytes } = decodeUpload(frame);
  if (!CAPTAIN_ID.test(header.captainId)) throw new Error("El Capitán de la subida no es válido.");
  const name = sanitizeName(header.name);
  if (bytes.byteLength === 0) throw new Error(`«${name}» está vacío.`);
  if (bytes.byteLength > MAX_ATTACHMENT_BYTES) {
    throw new Error(tooLargeMessage(name, bytes.byteLength));
  }
  const folder = path.join(root, "attachments", header.captainId);
  const file = path.join(folder, `${stamp(now)}-${salt()}-${name}`);
  // The name is already clean; this stays as the last line of defence against leaving the folder.
  if (path.dirname(file) !== folder) throw new Error("Nombre de archivo no permitido.");
  await mkdir(folder, { recursive: true });
  await writeFile(file, bytes, { flag: "wx" });
  return { path: file, name, size: bytes.byteLength };
}

export interface ReadAttachment {
  name: string;
  mimeType: string;
  data: string;
}

const OUTSIDE = "Ese archivo no es un adjunto.";

/** Reads a saved attachment. Only a real path inside <root>/attachments is read: `..` and symlinks
 * that lead out resolve to their target first, so they fail the check. */
export async function readAttachment(root: string, requested: string): Promise<ReadAttachment> {
  if (!path.isAbsolute(requested)) throw new Error(OUTSIDE);
  const base = await realpath(path.join(root, "attachments")).catch(() => {
    throw new Error(OUTSIDE);
  });
  const real = await realpath(requested).catch(() => {
    throw new Error(OUTSIDE);
  });
  if (!real.startsWith(base + path.sep)) throw new Error(OUTSIDE);
  const info = await stat(real);
  if (!info.isFile()) throw new Error(OUTSIDE);
  if (info.size > MAX_ATTACHMENT_BYTES)
    throw new Error(tooLargeMessage(path.basename(real), info.size));
  const name = shortAttachmentName(real);
  return {
    name,
    mimeType: imageTypeOf(name) ?? "application/octet-stream",
    data: (await readFile(real)).toString("base64"),
  };
}
