// The portfolio's action set. The UI, the agent dock and the MCP server all see these and nothing
// else, which is what makes "the same registry for all three" true and not a slogan.

import type { BotAdapter, BotKillPort } from "./adapters.ts";
import type { ContextStore } from "./context.ts";
import type { Runtime } from "./runtime.ts";

export interface ActionDeps {
  context: ContextStore;
  bots: BotAdapter;
  kill: BotKillPort;
}

const NO_INPUT = { type: "object", additionalProperties: false, properties: {} } as const;

export function registerPortfolioActions(runtime: Runtime, deps: ActionDeps): void {
  runtime.register({
    id: "portfolio.snapshot",
    description: "Current portfolio: total value, positions with weights, allocation by theme, bots and the count of proposals waiting for a human.",
    inputSchema: NO_INPUT,
    risk: "read",
    handler: async () => ({ ...(await deps.context.refresh()) }),
  });

  runtime.register({
    id: "bots.list",
    description: "All bots with status, health and profit and loss.",
    inputSchema: NO_INPUT,
    risk: "read",
    handler: async () => ({ bots: (await deps.bots.listBots()).map((b) => ({ ...b })) }),
  });

  runtime.register({
    id: "bots.propose_pause",
    description: "Suggest pausing a running bot. Stages a card for a human to review. It does not pause anything.",
    inputSchema: {
      type: "object",
      required: ["botId", "reason"],
      additionalProperties: false,
      properties: { botId: { type: "string", minLength: 1, maxLength: 64 }, reason: { type: "string", minLength: 8, maxLength: 280 } },
    },
    risk: "propose",
    summarize: (input) => `Pause ${String(input.botId)}: ${String(input.reason)}`,
    handler: async (input) => {
      const bot = (await deps.bots.listBots()).find((b) => b.id === input.botId);
      if (!bot) throw new Error(`Unknown bot: ${String(input.botId)}`);
      return { botId: bot.id, name: bot.name, from: bot.status, to: "paused", reason: String(input.reason) };
    },
  });

  runtime.register({
    id: "bots.halt",
    description: "Stop a bot's schedule immediately (kill switch). Needs a human confirmation. Moves no funds.",
    inputSchema: {
      type: "object",
      required: ["botId", "reason"],
      additionalProperties: false,
      properties: { botId: { type: "string", minLength: 1, maxLength: 64 }, reason: { type: "string", minLength: 8, maxLength: 280 } },
    },
    risk: "execute",
    summarize: (input) => `Halt ${String(input.botId)} now. Reason: ${String(input.reason)}`,
    handler: async (input) => {
      await deps.kill.halt(String(input.botId));
      return { halted: String(input.botId) };
    },
  });
}
