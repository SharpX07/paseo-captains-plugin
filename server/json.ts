// Providers do not all enforce outputSchema; Claude may wrap the JSON in a code fence or a
// sentence. Take the outermost object.
export function extractJson(text: string): unknown {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start === -1 || end <= start) throw new Error(`Respuesta sin JSON: ${text.slice(0, 200)}`);
  return JSON.parse(text.slice(start, end + 1));
}
