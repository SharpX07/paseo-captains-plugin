// Serves this machine's current Claude Code access token to one estación microVM, on its tap
// address only. It never sends the refresh token: if the VM held one, its refresh would rotate
// this machine's login. When the token is about to expire, a minimal `claude -p` makes Claude
// Code here refresh it. Usage: node token-server.mjs <bind-ip> <port> <secret-file>
import { execFile } from "node:child_process";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { homedir } from "node:os";

const [bind, port, secretFile] = process.argv.slice(2);
const secret = readFileSync(secretFile, "utf8").trim();
const CREDENTIALS = `${homedir()}/.claude/.credentials.json`;
const REFRESH_BEFORE_MS = 10 * 60_000;
let refreshingSince = 0;

function current() {
  const oauth = JSON.parse(readFileSync(CREDENTIALS, "utf8")).claudeAiOauth;
  return {
    claudeAiOauth: {
      accessToken: oauth.accessToken,
      expiresAt: oauth.expiresAt,
      scopes: oauth.scopes,
      subscriptionType: oauth.subscriptionType,
    },
  };
}

function refreshIfDue(expiresAt) {
  if (expiresAt - Date.now() > REFRESH_BEFORE_MS) return;
  if (Date.now() - refreshingSince < 4 * 60_000) return;
  refreshingSince = Date.now();
  execFile("claude", ["-p", "Responde solo: ok"], { cwd: homedir(), timeout: 120_000 }, (error) => {
    if (error) console.error(`[token-server] refresh failed: ${error.message}`);
  });
}

createServer((request, response) => {
  if (request.url !== "/credentials" || request.headers.authorization !== `Bearer ${secret}`) {
    response.writeHead(404).end();
    return;
  }
  try {
    const body = current();
    refreshIfDue(body.claudeAiOauth.expiresAt);
    response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(body));
  } catch (error) {
    console.error(`[token-server] ${String(error)}`);
    response.writeHead(500).end();
  }
}).listen(Number(port), bind, () => console.log(`[token-server] on ${bind}:${port}`));
