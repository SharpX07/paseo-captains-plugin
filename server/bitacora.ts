import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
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
