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

export const MAX_MESSAGES = 60;
export const MAX_DESCRIPTION = 500;
export const MAX_BODY_BYTES = 200_000;
const TOOL_ID = /^[a-z][a-z0-9_.-]{1,63}$/;

export type AgentRequest = { messages: unknown[]; actions: ActionDescriptor[]; context: unknown };
export type ParsedRequest = { ok: true; value: AgentRequest } | { ok: false; error: string };

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * The browser sends the tool catalog it wants the model to see. It cannot widen what runs, because every
 * tool executes in the browser through runtime.agent and the risk gate. Still: bound it, and refuse a catalog
 * where two ids map to one tool name, so "bots.halt" and "bots_halt" can never be confused for each other.
 */
export function parseAgentRequest(body: unknown): ParsedRequest {
  if (!isRecord(body)) return { ok: false, error: "body must be an object" };
  const { messages, actions, context } = body;
  if (!Array.isArray(messages) || messages.length === 0 || messages.length > MAX_MESSAGES) return { ok: false, error: "messages must be 1 to " + MAX_MESSAGES + " items" };
  for (const m of messages) {
    if (!isRecord(m) || (m.role !== "user" && m.role !== "assistant" && m.role !== "system") || !Array.isArray(m.parts)) return { ok: false, error: "a message is not a UI message" };
  }
  const list = actions === undefined ? [] : actions;
  if (!Array.isArray(list) || list.length > MAX_ACTIONS) return { ok: false, error: "actions must be at most " + MAX_ACTIONS + " items" };
  const seen = new Set<string>();
  const clean: ActionDescriptor[] = [];
  for (const a of list) {
    if (!isRecord(a) || typeof a.id !== "string" || !TOOL_ID.test(a.id)) return { ok: false, error: "an action id is invalid" };
    if (typeof a.description !== "string" || a.description.length > MAX_DESCRIPTION) return { ok: false, error: "an action description is invalid" };
    if (!isRecord(a.inputSchema) || a.inputSchema.type !== "object" || a.inputSchema.additionalProperties !== false) return { ok: false, error: "an action schema must be a closed object" };
    if (a.risk !== "read" && a.risk !== "propose" && a.risk !== "execute") return { ok: false, error: "an action risk is invalid" };
    const name = toToolName(a.id);
    if (seen.has(name)) return { ok: false, error: "two actions map to the tool name " + name };
    seen.add(name);
    clean.push({ id: a.id, description: a.description, inputSchema: a.inputSchema as ActionDescriptor["inputSchema"], risk: a.risk });
  }
  return { ok: true, value: { messages, actions: clean, context } };
}

/** Reads a request body but stops, and cancels the stream, once it passes the limit. Never buffers an oversized body. */
export async function readBounded(req: { headers: { get(name: string): string | null }; body: ReadableStream<Uint8Array> | null }, limit: number): Promise<string | null> {
  const declared = Number(req.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > limit) return null;
  if (!req.body) return "";
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > limit) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  return new TextDecoder().decode(Buffer.concat(chunks));
}

/** Headroom under MAX_MESSAGES so a long chat keeps working instead of being refused by the route. */
export const HISTORY_KEEP = MAX_MESSAGES - 10;

/** The most recent messages, starting at a user turn so no tool result is left without the call it answers. */
export function boundHistory<T extends { role: string }>(messages: readonly T[], keep = HISTORY_KEEP): T[] {
  if (messages.length <= keep) return [...messages];
  const tail = messages.slice(messages.length - keep);
  const firstUser = tail.findIndex((m) => m.role === "user");
  return firstUser === -1 ? [] : tail.slice(firstUser);
}
