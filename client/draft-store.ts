// The drafts of this session, by Capitán. The daemon keeps the durable copy (see use-draft.ts);
// this map outlives the chat screen so switching chats shows the text at once, before any RPC.
const held = new Map<string, string>();

export function heldDraft(captainId: string): string | undefined {
  return held.get(captainId);
}

// An empty draft is dropped, so sending leaves nothing behind.
export function holdDraft(captainId: string, text: string) {
  if (text === "") held.delete(captainId);
  else held.set(captainId, text);
}
