import { mkdir } from "node:fs/promises";
import path from "node:path";
import type { CaptainsStatus } from "../shared/status";
import { bitacoraHead, ensureBitacora } from "./bitacora";
import { State } from "./state";

export interface Layout {
  root: string;
  bitacora: string;
  bodega: string;
  stateFile: string;
}

export function layoutFor(root: string): Layout {
  return {
    root,
    bitacora: path.join(root, "kb"),
    bodega: path.join(root, "artifacts"),
    stateFile: path.join(root, "state", "harness.sqlite"),
  };
}

export interface Started {
  layout: Layout;
  state: State | null;
  errors: Partial<Record<Part, string>>;
}
type Part = "bitacora" | "bodega" | "state";

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

// Sets up the harness folders under `root`. A part that fails is reported by status() instead of
// stopping the plugin, so the status screen can say what is wrong.
export async function start(root: string): Promise<Started> {
  const layout = layoutFor(root);
  const errors: Started["errors"] = {};
  try {
    await ensureBitacora(layout.bitacora);
  } catch (error) {
    errors.bitacora = message(error);
  }
  try {
    await mkdir(layout.bodega, { recursive: true });
  } catch (error) {
    errors.bodega = message(error);
  }
  let state: State | null = null;
  try {
    state = new State(layout.stateFile);
  } catch (error) {
    errors.state = message(error);
  }
  return { layout, state, errors };
}

export async function status({ layout, state, errors }: Started): Promise<CaptainsStatus> {
  const head = errors.bitacora ? null : await bitacoraHead(layout.bitacora);
  return {
    root: layout.root,
    bitacora: {
      ok: !errors.bitacora && head !== null,
      detail: errors.bitacora ?? head ?? "Sin commits",
      path: layout.bitacora,
      head,
    },
    bodega: { ok: !errors.bodega, detail: errors.bodega ?? "Lista", path: layout.bodega },
    state: {
      ok: state !== null,
      detail: errors.state ?? "Lista",
      path: layout.stateFile,
      schemaVersion: state?.schemaVersion ?? 0,
      counts: state?.counts() ?? {},
    },
  };
}
