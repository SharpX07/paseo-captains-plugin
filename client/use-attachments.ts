import { useRpc } from "@getpaseo/plugin/client";
import { useCallback, useRef, useState } from "react";
import {
  AGENT_IMAGE_TYPES,
  appendPathLine,
  encodeUpload,
  MAX_ATTACHMENT_BYTES,
  pathLine,
  tooLargeMessage,
} from "../shared/attachments";
import { uploadAttachmentRpc } from "../shared/rpc";
import { pickFiles, toBase64, type WebFile } from "./web";

export interface AttachedImage {
  path: string;
  data: string;
  mimeType: string;
}

// Files attached to a Capitán's chat message: each one goes to the daemon, its path lands in the
// draft, and images are kept to travel with the message as images too.
export function useAttachments(
  captainId: string,
  addToDraft: (change: (draft: string) => string) => void,
  onError: (message: string) => void,
) {
  const upload = useRpc(uploadAttachmentRpc);
  const [busy, setBusy] = useState(0);
  const images = useRef<AttachedImage[]>([]);

  const attachOne = useCallback(
    async (file: WebFile) => {
      if (file.size > MAX_ATTACHMENT_BYTES) throw new Error(tooLargeMessage(file.name, file.size));
      const bytes = new Uint8Array(await file.arrayBuffer());
      const saved = await upload(encodeUpload({ captainId, name: file.name }, bytes));
      if (AGENT_IMAGE_TYPES.has(file.type)) {
        images.current.push({ path: saved.path, data: toBase64(bytes), mimeType: file.type });
      }
      addToDraft((draft) => appendPathLine(draft, saved.path));
    },
    [upload, captainId, addToDraft],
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

  // The images whose Path line is still in the text: deleting the line drops the image.
  const imagesIn = useCallback(
    (text: string) => images.current.filter((image) => text.includes(pathLine(image.path))),
    [],
  );
  // Forgets the images a send took, once it went out.
  const release = useCallback((sent: readonly AttachedImage[]) => {
    images.current = images.current.filter((image) => !sent.includes(image));
  }, []);

  return { busy, attach, choose, imagesIn, release };
}
