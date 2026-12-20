// Inside an estación microVM: keeps ~/.claude/.credentials.json current from the token server on
// the host. Usage: node fetch-credentials.mjs <url> <secret> [--loop]
import { mkdirSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";

const [url, secret, mode] = process.argv.slice(2);
const dir = `${homedir()}/.claude`;

async function fetchOnce() {
  const response = await fetch(url, { headers: { authorization: `Bearer ${secret}` } });
  if (!response.ok) throw new Error(`token server answered ${response.status}`);
  const body = await response.text();
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  writeFileSync(`${dir}/.credentials.json.tmp`, body, { mode: 0o600 });
  renameSync(`${dir}/.credentials.json.tmp`, `${dir}/.credentials.json`);
}

for (;;) {
  try {
    await fetchOnce();
    if (mode !== "--loop") break;
    await new Promise((resolve) => setTimeout(resolve, 4 * 60_000));
  } catch (error) {
    console.error(`[credentials] ${String(error)}`);
    await new Promise((resolve) => setTimeout(resolve, 10_000));
  }
}
