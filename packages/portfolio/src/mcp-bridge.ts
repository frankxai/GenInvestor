// Exposes the agent surface as MCP tools. It takes `runtime.agent` and nothing wider, so a tool
// call has no path to approve a proposal even if a caller crafts hostile arguments: the method
// does not exist on the object this file holds.

import type { ToolDef, ToolResult } from "../../mcp/src/server.ts";
import type { ActionDescriptor, AgentSurface, InvokeOutcome, Risk } from "./runtime.ts";

const ANNOTATIONS: Record<Risk, ToolDef["annotations"]> = {
  read: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  propose: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  execute: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false },
};

const MCP_ORIGIN = "mcp";

export function outcomeToResult(outcome: InvokeOutcome): ToolResult {
  switch (outcome.kind) {
    case "result":
      return { text: JSON.stringify(outcome.value), structured: { kind: "result", value: outcome.value } };
    case "staged":
      return {
        text: `Staged for a human. Nothing has run. Proposal ${outcome.proposal.id}: ${outcome.proposal.summary}`,
        structured: { kind: "staged", proposalId: outcome.proposal.id, summary: outcome.proposal.summary, draft: outcome.proposal.draft },
      };
    case "denied":
      return { text: `Denied: ${outcome.reason}`, structured: { kind: "denied" }, isError: true };
    case "invalid":
      return { text: `Invalid input: ${outcome.errors.join("; ")}`, structured: { kind: "invalid", errors: outcome.errors }, isError: true };
    case "failed":
      return { text: `Failed: ${outcome.error}`, structured: { kind: "failed" }, isError: true };
  }
}

// MCP tool names allow letters, digits, underscore, dash and dot.
const toolName = (id: string): string => id.replace(/[^A-Za-z0-9_.-]/g, "_");

export function toolsFromAgent(agent: AgentSurface): ToolDef[] {
  return agent.list().map((a: ActionDescriptor): ToolDef => ({
    name: toolName(a.id),
    title: a.id,
    description: a.risk === "read" ? a.description : `${a.description} [${a.risk}: a human must act before anything happens]`,
    inputSchema: a.inputSchema,
    annotations: ANNOTATIONS[a.risk],
    handler: async (args) => outcomeToResult(await agent.invoke(a.id, args, MCP_ORIGIN)),
  }));
}
