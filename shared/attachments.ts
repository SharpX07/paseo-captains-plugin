// Chat attachments. The bytes cross the wire as one top-level Uint8Array (a nested one fails
// validation), so the name and the Capitán ride in a small JSON header in front of them.
export const MAX_ATTACHMENT_BYTES = 20 * 1024 * 1024;

// The image types the agents take as images. Anything else attaches as a path only.
export const AGENT_IMAGE_TYPES: ReadonlySet<string> = new Set([
  "image/png",
  "image/jpeg",
  "image/gif",
  "image/webp",
]);

export interface UploadHeader {
  captainId: string;
  name: string;
}

const HEADER_LENGTH_BYTES = 4;

export function megabytes(bytes: number) {
  return `${Math.round((bytes / (1024 * 1024)) * 10) / 10} MB`;
}

export function tooLargeMessage(name: string, size: number) {
  return `«${name}» pesa ${megabytes(size)}; el máximo es ${megabytes(MAX_ATTACHMENT_BYTES)}.`;
}

export function encodeUpload(header: UploadHeader, bytes: Uint8Array): Uint8Array {
  const head = new TextEncoder().encode(JSON.stringify(header));
  const frame = new Uint8Array(HEADER_LENGTH_BYTES + head.byteLength + bytes.byteLength);
  new DataView(frame.buffer).setUint32(0, head.byteLength);
  frame.set(head, HEADER_LENGTH_BYTES);
  frame.set(bytes, HEADER_LENGTH_BYTES + head.byteLength);
  return frame;
}

export function decodeUpload(frame: Uint8Array): { header: UploadHeader; bytes: Uint8Array } {
  const view = new DataView(frame.buffer, frame.byteOffset, frame.byteLength);
  const length = frame.byteLength < HEADER_LENGTH_BYTES ? 0 : view.getUint32(0);
  if (length === 0 || HEADER_LENGTH_BYTES + length > frame.byteLength) {
    throw new Error("La subida no trae un encabezado válido.");
  }
  const text = new TextDecoder().decode(
    frame.subarray(HEADER_LENGTH_BYTES, HEADER_LENGTH_BYTES + length),
  );
  const parsed: unknown = JSON.parse(text);
  const header = parsed as Partial<UploadHeader> | null;
  if (typeof header?.captainId !== "string" || typeof header.name !== "string") {
    throw new Error("La subida no trae un encabezado válido.");
  }
  return {
    header: { captainId: header.captainId, name: header.name },
    bytes: frame.subarray(HEADER_LENGTH_BYTES + length),
  };
}

export function pathLine(path: string) {
  return `Path: ${path}`;
}

/** Adds each attachment's path on its own line at the end of the text. */
export function withPathLines(text: string, paths: readonly string[]) {
  const lines = paths.map(pathLine).join("\n");
  if (!lines) return text;
  const body = text.replace(/\s+$/, "");
  return body ? `${body}\n${lines}` : lines;
}

// A saved upload is <root>/attachments/<captainId>/<stamp>-<salt>-<name>. The client does not know
// the root, so it recognises the folder; the daemon re-checks the real path before reading.
const ATTACHMENT_PATH_LINE = /^Path: (\/.*\/attachments\/[a-z0-9][a-z0-9-]*\/[^/\n]+)[ \t]*$/gm;
const STAMP_PREFIX = /^\d{8}-\d{6}-[0-9a-f]{6}-/;

/** The text without its attachment `Path:` lines, and the paths those lines named. */
export function splitAttachmentPaths(text: string) {
  const paths: string[] = [];
  const rest = text.replace(ATTACHMENT_PATH_LINE, (_line, path: string) => {
    paths.push(path);
    return "";
  });
  return { text: rest.replace(/\n{3,}/g, "\n\n").trim(), paths };
}

/** The file name without its folder and the stamp and salt the daemon put in front. */
export function shortAttachmentName(path: string) {
  const base = path.split("/").pop() ?? path;
  return base.replace(STAMP_PREFIX, "") || base;
}

const MIME_BY_EXTENSION: Readonly<Record<string, string>> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
};

/** The image type a file name says, or null when it is not an image the chat can preview. */
export function imageTypeOf(name: string): string | null {
  const dot = name.lastIndexOf(".");
  return dot < 0 ? null : (MIME_BY_EXTENSION[name.slice(dot + 1).toLowerCase()] ?? null);
}
