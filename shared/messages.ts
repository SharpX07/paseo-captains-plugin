// Messages the harness sends a Capitán start with a tag such as "[Buzón]"; Miguel's do not.
const TAG = /^\[([^\]\n]{1,40})\]\s*/;

export function isHarnessMessage(text: string) {
  return TAG.test(text.trimStart());
}

// "[Buzón] Los PRs…" → { tag: "Buzón", body: "Los PRs…" }.
export function splitHarnessMessage(text: string) {
  const trimmed = text.trimStart();
  const match = TAG.exec(trimmed);
  return match
    ? { tag: match[1], body: trimmed.slice(match[0].length) }
    : { tag: null, body: text };
}
