import type { PluginScreenProps, PluginWorkspaceLayout } from "@getpaseo/plugin/client";
import { useRpc } from "@getpaseo/plugin/client";
import { useToast } from "@getpaseo/plugin/client/ui";
import { type RefObject, useEffect } from "react";
import type { z } from "zod";
import { locateFileRpc } from "../shared/file-link";
import { listenForFileLinks } from "./file-link-click";
import { errorText } from "./overview";

type LayoutOf = (workspaceId: string) => PluginWorkspaceLayout;

// Set by the plugin's client entry: the workspace layouts a pressed path opens in.
let layoutOf: LayoutOf | null = null;
export function provideWorkspaceLayouts(source: LayoutOf | null) {
  layoutOf = source;
}

// A workspace the daemon just opened for the Bodega may not have reached this client yet.
const RETRY_MS = 800;

type Found = z.output<typeof locateFileRpc.output>;

function reveal(found: Found) {
  const layout = layoutOf?.(found.workspaceId);
  if (!layout) throw new Error("Este cliente no puede abrir archivos");
  if (found.directory) {
    layout.open({ panelId: "paseo/files", params: found.path ? { reveal: found.path } : {} });
    layout.explorer.show();
    return;
  }
  const { path, lineStart, lineEnd } = found;
  layout.open({
    panelId: "paseo/file",
    params: { path, ...(lineStart ? { lineStart } : {}), ...(lineEnd ? { lineEnd } : {}) },
  });
}

async function revealSoon(found: Found) {
  try {
    reveal(found);
  } catch {
    await new Promise((resolve) => setTimeout(resolve, RETRY_MS));
    reveal(found);
  }
}

/** File paths in the Capitán's replies open in Paseo's file panel, in the workspace that holds them. */
export function useFileLinks(
  captainId: string,
  pane: RefObject<unknown>,
  navigation: PluginScreenProps["navigation"],
) {
  const locate = useRpc(locateFileRpc);
  const toast = useToast();
  useEffect(() => {
    let alive = true;
    const onPath = async (href: string) => {
      try {
        const found = await locate({ captainId, href });
        await revealSoon(found);
        navigation?.openWorkspace({ workspaceId: found.workspaceId });
      } catch (error) {
        if (alive) toast.show(errorText(error), { variant: "error" });
      }
    };
    const stop = listenForFileLinks(
      () => pane.current,
      (href) => void onPath(href),
    );
    return () => {
      alive = false;
      stop();
    };
  }, [captainId, pane, navigation, locate, toast]);
}
