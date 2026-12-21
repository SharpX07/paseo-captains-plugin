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

/** Adds the attachment's path on its own line at the end of the draft. */
export function appendPathLine(draft: string, path: string) {
  const line = pathLine(path);
  if (!draft.trim()) return line;
  return `${draft.replace(/\s+$/, "")}\n${line}`;
}
