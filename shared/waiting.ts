export type Waiting = "permission" | "question";

// What an agent waits on Miguel for. A pending request keeps its status at "running", so the
// status alone reads as busy. A question outranks a permission.
export function waitingOn(requests: readonly { kind?: string }[] | undefined): Waiting | null {
  if (!requests || requests.length === 0) return null;
  return requests.some((request) => request.kind === "question") ? "question" : "permission";
}
