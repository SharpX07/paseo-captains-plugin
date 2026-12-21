// Adaptado de paseo-bots (MIT): client/stop-agent.ts

// The part of Paseo's agent handle that stopping needs. Kept structural so the test can pass a fake.
export interface StoppableAgent {
  refresh(): Promise<{
    agent: { status: string; pendingPermissions: readonly { id: string }[] };
  } | null>;
  reload(): Promise<unknown>;
  respondToPermission(options: {
    requestId: string;
    response: { behavior: "deny"; interrupt: true; message: string };
  }): Promise<void>;
}

const ACTIVE = new Set(["running", "initializing"]);

/**
 * Stops the agent's turn with the public SDK, no `cancel()` needed: a pending permission is denied
 * with `interrupt`, otherwise `reload()` reopens the provider session, which ends the running turn
 * and keeps the history. It sends no new message.
 */
export async function stopAgent(agent: StoppableAgent): Promise<void> {
  const snapshot = await agent.refresh();
  if (!snapshot) throw new Error("Este chat ya no está disponible.");
  const permission = snapshot.agent.pendingPermissions[0];
  if (!permission) {
    if (ACTIVE.has(snapshot.agent.status)) await agent.reload();
    return;
  }
  try {
    await agent.respondToPermission({
      requestId: permission.id,
      response: { behavior: "deny", interrupt: true, message: "Interrumpido por Miguel." },
    });
  } catch (error) {
    // Another client may have answered while Stop read the snapshot. Fall back only when that
    // request is gone; a connection error stays visible.
    const latest = await agent.refresh().catch(() => null);
    if (!latest || latest.agent.pendingPermissions.some((entry) => entry.id === permission.id)) {
      throw error;
    }
    if (ACTIVE.has(latest.agent.status)) await agent.reload();
  }
}
