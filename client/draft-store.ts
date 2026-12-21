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

// «Citar» on a message adds its quote to the open chat's composer.
type QuoteListener = (quote: string) => void;
const quoteListeners = new Map<string, Set<QuoteListener>>();

export function onQuote(captainId: string, listener: QuoteListener) {
  const listeners = quoteListeners.get(captainId) ?? new Set();
  listeners.add(listener);
  quoteListeners.set(captainId, listeners);
  return () => {
    listeners.delete(listener);
  };
}

export function sendQuote(captainId: string, quote: string) {
  for (const listener of quoteListeners.get(captainId) ?? []) listener(quote);
}
