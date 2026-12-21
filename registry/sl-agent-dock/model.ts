import type { ActionDescriptor, InvokeOutcome } from "@/lib/starlight/portfolio/runtime";

/** Model providers restrict tool names, so "bots.halt" travels as "bots_halt". */
export const toToolName = (actionId: string): string => actionId.replace(/[^A-Za-z0-9_-]/g, "_");

export function actionForTool(actions: readonly ActionDescriptor[], toolName: string): ActionDescriptor | undefined {
  return actions.find((a) => toToolName(a.id) === toolName);
}

/** What the model is told came back. A staged action is reported as not yet run, so it cannot claim success. */
export function outcomeForModel(outcome: InvokeOutcome): { [key: string]: unknown } {
  switch (outcome.kind) {
    case "result":
      return { kind: "result", value: outcome.value };
    case "staged":
      return { kind: "staged", proposalId: outcome.proposal.id, summary: outcome.proposal.summary, note: "Nothing has run. A human must review and confirm." };
    case "denied":
      return { kind: "denied", reason: outcome.reason };
    case "invalid":
      return { kind: "invalid", errors: outcome.errors };
    case "failed":
      return { kind: "failed", error: outcome.error };
  }
}

export const MAX_ACTIONS = 32;

/** Position-aware context for the system prompt: the numbers the agent may rely on, as one block of JSON. */
export function contextBlock(context: unknown): string {
  if (context === null || context === undefined) return "No portfolio snapshot is available yet. Call portfolio_snapshot before answering about positions.";
  return `Current portfolio snapshot (read-only, may be stale):\n${JSON.stringify(context)}`;
}
