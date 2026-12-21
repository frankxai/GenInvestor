import { convertToModelMessages, createUIMessageStreamResponse, isStepCount, jsonSchema, streamText, toUIMessageStream, tool } from "ai";
import type { ToolSet, UIMessage } from "ai";
import { MAX_ACTIONS, contextBlock, toToolName } from "@/components/starlight/sl-agent-dock/model";
import { createMockAgentModel } from "@/components/starlight/sl-agent-dock/mock-model";
import type { ActionDescriptor } from "@/lib/starlight/portfolio/runtime";

export const maxDuration = 30;

const INSTRUCTIONS =
  "You help a person read their portfolio. You can read data and stage suggestions. You cannot place orders or change anything yourself: " +
  "any action that is not a read is staged for the person to confirm, and you must say it has not run until they do. Never claim a trade or a halt happened.";

export async function POST(req: Request): Promise<Response> {
  const body = (await req.json()) as { messages: UIMessage[]; actions?: ActionDescriptor[]; context?: unknown };
  const actions = (body.actions ?? []).slice(0, MAX_ACTIONS);

  // No `execute`: every tool runs in the browser through runtime.agent, where the risk gate lives.
  const tools: ToolSet = Object.fromEntries(
    actions.map((a) => [toToolName(a.id), tool({ description: a.description, inputSchema: jsonSchema(a.inputSchema) })]),
  );

  const result = streamText({
    model: process.env.PORTFOLIO_AGENT_MODEL ?? createMockAgentModel(),
    instructions: `${INSTRUCTIONS}\n\n${contextBlock(body.context)}`,
    messages: await convertToModelMessages(body.messages),
    stopWhen: isStepCount(4),
    tools,
  });

  return createUIMessageStreamResponse({ stream: toUIMessageStream({ stream: result.stream }) });
}
