import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);

// The Bitácora is the harness's own git repo, separate from the product repos and from the
// Bodega. Commits use a fixed local identity so nothing personal ends up in its history.
const GIT_IDENTITY = ["-c", "user.name=Capitanes", "-c", "user.email=capitanes@localhost"];

const FOLDERS = ["domains", "captains", "contracts", "adr"];

const HARNESS_MD = `# Reglas del harness

Reglas que valen para todos los agentes del harness, en cualquier repo. Las reglas de un repo
viven en su propio AGENTS.md; las de un Capitán, en \`captains/<capitan>/rules.md\`.

- El estado vive en archivos, no en el chat.
- La comunicación va de padre a hijo: Almirante → Capitán → Marinero.
- Toda afirmación apunta a evidencia en la Bodega o a un log de CI.
- Nadie mergea: el merge lo hace Miguel desde el Buzón.
`;

async function git(cwd: string, args: string[]) {
  const { stdout } = await run("git", [...GIT_IDENTITY, ...args], { cwd });
  return stdout.trim();
}

export async function ensureBitacora(dir: string): Promise<void> {
  await mkdir(dir, { recursive: true });
  if (!existsSync(path.join(dir, ".git"))) {
    await git(dir, ["init", "--initial-branch=main"]);
  }
  for (const folder of FOLDERS) {
    const keep = path.join(dir, folder, ".gitkeep");
    if (!existsSync(keep)) {
      await mkdir(path.dirname(keep), { recursive: true });
      await writeFile(keep, "");
    }
  }
  const harnessMd = path.join(dir, "harness.md");
  if (!existsSync(harnessMd)) await writeFile(harnessMd, HARNESS_MD);
  const pending = await git(dir, ["status", "--porcelain"]);
  if (pending) {
    await git(dir, ["add", "-A"]);
    await git(dir, ["commit", "-m", "Bitácora: estructura inicial"]);
  }
}

export async function bitacoraHead(dir: string): Promise<string | null> {
  try {
    return await git(dir, ["log", "-1", "--format=%h %s"]);
  } catch {
    return null;
  }
}

// The Bitácora is local. A configured remote sends its history, with every ticket and decision, to
// a third party. Credentials in a URL are dropped before it is shown.
export async function bitacoraRemotes(dir: string): Promise<string[]> {
  try {
    const out = await git(dir, ["remote", "-v"]);
    const urls = out.split("\n").map((line) => line.split(/\s+/)[1]);
    return [...new Set(urls.filter(Boolean))].map((url) => url.replace(/\/\/[^/@]*@/, "//"));
  } catch {
    return [];
  }
}

// Git commits in one repo must not overlap, so every write goes through this queue.
let queue: Promise<unknown> = Promise.resolve();

function serialized<T>(work: () => Promise<T>): Promise<T> {
  const next = queue.then(work, work);
  queue = next.catch(() => undefined);
  return next;
}

export interface BitacoraFile {
  // Path inside the Bitácora, such as `captains/capitan-pagos/plan.md`.
  relative: string;
  content: string;
}

// Writes the files and commits them as one change. Returns the new HEAD, or the current HEAD when
// nothing changed.
export function commitFiles(
  dir: string,
  files: BitacoraFile[],
  message: string,
): Promise<string | null> {
  return serialized(async () => {
    for (const file of files) {
      const target = resolveInside(dir, file.relative);
      await mkdir(path.dirname(target), { recursive: true });
      await writeFile(target, file.content);
    }
    await git(dir, ["add", "--", ...files.map((file) => file.relative)]);
    const staged = await git(dir, ["diff", "--cached", "--name-only"]);
    if (staged) await git(dir, ["commit", "-m", message]);
    return bitacoraHead(dir);
  });
}

// Writes the files only if none of them exists yet; an existing file is left as it is.
export async function seedFiles(dir: string, files: BitacoraFile[], message: string) {
  const missing = files.filter((file) => !existsSync(resolveInside(dir, file.relative)));
  if (missing.length > 0) await commitFiles(dir, missing, message);
}

export function resolveInside(dir: string, relative: string): string {
  const target = path.resolve(dir, relative);
  if (target !== dir && !target.startsWith(dir + path.sep)) {
    throw new Error(`${relative} queda fuera de la Bitácora`);
  }
  return target;
}

export async function listDir(dir: string, relative: string): Promise<string[]> {
  try {
    return await readdir(resolveInside(dir, relative));
  } catch {
    return [];
  }
}
