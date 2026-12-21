import { convertToModelMessages, createUIMessageStreamResponse, isStepCount, jsonSchema, streamText, toUIMessageStream, tool } from "ai";
import type { ToolSet, UIMessage } from "ai";
import { MAX_BODY_BYTES, contextBlock, parseAgentRequest, readBounded, toToolName } from "@/components/starlight/sl-agent-dock/model";
import { createMockAgentModel } from "@/components/starlight/sl-agent-dock/mock-model";

export const maxDuration = 30;

const INSTRUCTIONS =
  "You help a person read their portfolio. You can read data and stage suggestions. You cannot place orders or change anything yourself: " +
  "any action that is not a read is staged for the person to confirm, and you must say it has not run until they do. Never claim a trade or a halt happened.";

export async function POST(req: Request): Promise<Response> {
  const raw = await readBounded(req, MAX_BODY_BYTES);
  if (raw === null) return Response.json({ error: "request too large" }, { status: 413 });
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return Response.json({ error: "body is not JSON" }, { status: 400 });
  }
  const parsed = parseAgentRequest(json);
  if (!parsed.ok) return Response.json({ error: parsed.error }, { status: 400 });
  const body = parsed.value;
  const actions = body.actions;

  // No `execute`: every tool runs in the browser through runtime.agent, where the risk gate lives.
  const tools: ToolSet = Object.fromEntries(
    actions.map((a) => [toToolName(a.id), tool({ description: a.description, inputSchema: jsonSchema(a.inputSchema) })]),
  );

  const result = streamText({
    model: process.env.PORTFOLIO_AGENT_MODEL ?? createMockAgentModel(),
    instructions: `${INSTRUCTIONS}\n\n${contextBlock(body.context)}`,
    messages: await convertToModelMessages(body.messages as UIMessage[]),
    stopWhen: isStepCount(4),
    tools,
  });

  return createUIMessageStreamResponse({ stream: toUIMessageStream({ stream: result.stream }) });
}
