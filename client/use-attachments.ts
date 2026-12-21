import { useRpc } from "@getpaseo/plugin/client";
import { useCallback, useRef, useState } from "react";
import {
  AGENT_IMAGE_TYPES,
  encodeUpload,
  MAX_ATTACHMENT_BYTES,
  shortAttachmentName,
  tooLargeMessage,
} from "../shared/attachments";
import { readAttachmentRpc, uploadAttachmentRpc } from "../shared/rpc";
import { pickFiles, toBase64, type WebFile } from "./web";

// A file waiting in the composer. Images carry their bytes: they are the thumbnail now and travel
// with the message as an image when it goes out.
export interface PendingAttachment {
  id: number;
  path: string;
  name: string;
  image: { data: string; mimeType: string } | null;
}

// Files attached to a Capitán's chat message: each one goes to the daemon and waits as a chip above
// the input. Sending turns the chips into `Path:` lines (and images) on the message.
export function useAttachments(captainId: string, onError: (message: string) => void) {
  const upload = useRpc(uploadAttachmentRpc);
  const read = useRpc(readAttachmentRpc);
  const [busy, setBusy] = useState(0);
  const [items, setItems] = useState<PendingAttachment[]>([]);
  const nextId = useRef(0);

  const attachOne = useCallback(
    async (file: WebFile) => {
      if (file.size > MAX_ATTACHMENT_BYTES) throw new Error(tooLargeMessage(file.name, file.size));
      const bytes = new Uint8Array(await file.arrayBuffer());
      const saved = await upload(encodeUpload({ captainId, name: file.name }, bytes));
      const image = AGENT_IMAGE_TYPES.has(file.type)
        ? { data: toBase64(bytes), mimeType: file.type }
        : null;
      nextId.current += 1;
      const item = {
        id: nextId.current,
        path: saved.path,
        name: shortAttachmentName(saved.path),
        image,
      };
      setItems((current) => current.concat(item));
    },
    [upload, captainId],
  );

  const attach = useCallback(
    async (files: readonly WebFile[]) => {
      setBusy((count) => count + files.length);
      for (const file of files) {
        try {
          await attachOne(file);
        } catch (error) {
          onError(error instanceof Error ? error.message : String(error));
        } finally {
          setBusy((count) => count - 1);
        }
      }
    },
    [attachOne, onError],
  );

  const choose = useCallback(async () => attach(await pickFiles()), [attach]);
  const remove = useCallback(
    (id: number) => setItems((current) => current.filter((item) => item.id !== id)),
    [],
  );
  // Hands the chips to a send. A failed send puts them back.
  const take = useCallback(() => {
    const taken = items;
    setItems([]);
    return taken;
  }, [items]);
  const putBack = useCallback(
    (taken: readonly PendingAttachment[]) => setItems((current) => taken.concat(current)),
    [],
  );

  // Brings back the files of a withdrawn queued message: its `Path:` lines name them. Images are
  // read again so they go out as images, as they did the first time.
  const restore = useCallback(
    async (paths: readonly string[]) => {
      const restored = await Promise.all(
        paths.map(async (path) => {
          const file = await read({ path }).catch(() => null);
          if (!file)
            onError(`No se pudo leer «${shortAttachmentName(path)}»; se adjunta sin imagen.`);
          nextId.current += 1;
          const image =
            file && AGENT_IMAGE_TYPES.has(file.mimeType)
              ? { data: file.data, mimeType: file.mimeType }
              : null;
          return { id: nextId.current, path, name: shortAttachmentName(path), image };
        }),
      );
      putBack(restored);
    },
    [read, onError, putBack],
  );

  return { busy, items, attach, choose, remove, take, putBack, restore };
}
