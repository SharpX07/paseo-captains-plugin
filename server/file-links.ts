import {
  type FileLink,
  isInside,
  locateIn,
  normalizePath,
  parseFileLink,
} from "../shared/file-link";
import type { Crew, PaseoApi } from "./crew";

// Resolves a path pressed in a Capitán's chat to a workspace of this daemon: the closest one that
// holds it (the Capitán's repo, a Marinero's worktree, any other), else the Bodega, which gets a
// workspace of its own the first time one of its files is opened. Nothing outside those opens.

export async function locateFile(
  crew: Crew,
  paseo: PaseoApi,
  bodega: string,
  input: { captainId: string; href: string },
) {
  const captain = (await crew.state()).captain(input.captainId);
  if (!captain) throw new Error(`No existe el Capitán ${input.captainId}`);
  const link = parseFileLink(input.href, captain.repo);
  if (!link) throw new Error("No es una ruta de archivo");
  const { entries } = await paseo.workspaces.list({ filter: { includeBackground: true } });
  const roots = entries.map((workspace) => ({
    id: workspace.id,
    directory: workspace.workspaceDirectory ?? workspace.projectRootPath,
  }));
  const found = locateIn(link.path, roots) ?? (await inBodega(paseo, bodega, link));
  if (!found) throw new Error("La ruta no está en un workspace de Paseo ni en la Bodega");
  if (!found.relative && !link.directory) throw new Error("La ruta es una carpeta");
  return {
    workspaceId: found.workspaceId,
    path: found.relative,
    directory: link.directory,
    ...(link.lineStart ? { lineStart: link.lineStart } : {}),
    ...(link.lineEnd ? { lineEnd: link.lineEnd } : {}),
  };
}

async function inBodega(paseo: PaseoApi, bodega: string, link: FileLink) {
  const root = normalizePath(bodega);
  if (!root || !isInside(link.path, root)) return null;
  const workspace = await paseo.workspaces.open(root);
  return { workspaceId: workspace.id, relative: link.path.slice(root.length).replace(/^\//, "") };
}
