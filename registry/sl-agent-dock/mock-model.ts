import { MockLanguageModelV3, simulateReadableStream } from "ai/test";

type Prompt = { role: string; content: unknown }[];

const FINISH = {
  type: "finish" as const,
  finishReason: { raw: undefined, unified: "stop" as const },
  usage: {
    inputTokens: { total: 0, noCache: 0, cacheRead: undefined, cacheWrite: undefined },
    outputTokens: { total: 0, text: 0, reasoning: undefined },
  },
};

const BOT_HINTS: [RegExp, string][] = [
  [/eth|grid/i, "bot-grid-eth"],
  [/btc|dca/i, "bot-dca-btc"],
  [/rebalance/i, "bot-rebalance"],
];

function lastUserText(prompt: Prompt): string {
  const user = [...prompt].reverse().find((m) => m.role === "user");
  const parts = Array.isArray(user?.content) ? (user?.content as { type: string; text?: string }[]) : [];
  return parts.map((p) => (p.type === "text" ? (p.text ?? "") : "")).join(" ");
}

function plan(prompt: Prompt, tools: Set<string>): { call: { name: string; input: object } | null; text: string } {
  if (prompt[prompt.length - 1]?.role === "tool") {
    const raw = JSON.stringify(prompt[prompt.length - 1]?.content ?? "");
    return { call: null, text: raw.includes("staged") ? "That is staged for you. Nothing has run. Review it in the approval cards and confirm if you agree." : "Here is what the tool returned. Ask me to look closer at anything." };
  }
  const said = lastUserText(prompt);
  const bot = BOT_HINTS.find(([re]) => re.test(said))?.[1] ?? "bot-grid-eth";
  const reason = "Requested in the agent dock";
  const pick = (name: string, input: object) => (tools.has(name) ? { call: { name, input }, text: "" } : null);
  const chosen =
    (/halt|kill|stop/i.test(said) && pick("bots_halt", { botId: bot, reason })) ||
    (/pause/i.test(said) && pick("bots_propose_pause", { botId: bot, reason })) ||
    (/bots?\b|status/i.test(said) && pick("bots_list", {})) ||
    (/portfolio|snapshot|value|balance|position|allocation/i.test(said) && pick("portfolio_snapshot", {}));
  return chosen || { call: null, text: "I can read the portfolio and the bots, suggest pausing a bot, or stage a halt for you to confirm. I never run a halt myself." };
}

/** Deterministic stand-in so the dock works with no key and no spend. Set PORTFOLIO_AGENT_MODEL to use a real model. */
export function createMockAgentModel(): MockLanguageModelV3 {
  return new MockLanguageModelV3({
    doStream: async (options) => {
      const tools = new Set((options.tools ?? []).map((t) => t.name));
      const { call, text } = plan(options.prompt as unknown as Prompt, tools);
      const body = call
        ? [
            { type: "tool-input-start" as const, id: "call-1", toolName: call.name },
            { type: "tool-input-delta" as const, id: "call-1", delta: JSON.stringify(call.input) },
            { type: "tool-input-end" as const, id: "call-1" },
            { type: "tool-call" as const, toolCallId: "call-1", toolName: call.name, input: JSON.stringify(call.input) },
          ]
        : [
            { type: "text-start" as const, id: "t-1" },
            { type: "text-delta" as const, id: "t-1", delta: text },
            { type: "text-end" as const, id: "t-1" },
          ];
      const chunks = [...body, FINISH];
      return { stream: simulateReadableStream({ chunks, chunkDelayInMs: 20 }) };
    },
  });
}
