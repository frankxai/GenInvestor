"use client";

import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, lastAssistantMessageIsCompleteWithToolCalls } from "ai";
import { useRef, useState } from "react";
import type { ReactNode } from "react";
import type { AgentSurface } from "@/lib/starlight/portfolio/runtime";
import { actionForTool, boundHistory, outcomeForModel } from "./model";

export interface SlAgentDockProps {
  /** The agent surface only. This component never receives a way to approve anything. */
  agent: AgentSurface;
  /** Latest portfolio snapshot, sent with each request so answers are position-aware. */
  getContext?: () => unknown;
  /** Called after every tool outcome so the page can refresh bots and approval cards. */
  onActivity?: () => void;
  /** Approval cards go here. They belong to the human surface and are rendered by the page. */
  approvals?: ReactNode;
  api?: string;
  className?: string;
}

const short = (value: unknown): string => {
  const text = typeof value === "string" ? value : JSON.stringify(value);
  return text.length > 220 ? `${text.slice(0, 220)}\u2026` : text;
};

export function SlAgentDock({ agent, getContext, onActivity, approvals, api = "/api/portfolio-agent", className }: SlAgentDockProps) {
  const [input, setInput] = useState("");
  const actions = useRef(agent.list());

  const { messages, sendMessage, addToolOutput, status, error, setMessages } = useChat({
    transport: new DefaultChatTransport({
      api,
      prepareSendMessagesRequest: ({ messages: history }) => ({ body: { messages: boundHistory(history), actions: actions.current, context: getContext?.() ?? null } }),
    }),
    sendAutomaticallyWhen: lastAssistantMessageIsCompleteWithToolCalls,
    async onToolCall({ toolCall }) {
      const action = actionForTool(actions.current, toolCall.toolName);
      if (!action) {
        addToolOutput({ tool: toolCall.toolName, toolCallId: toolCall.toolCallId, state: "output-error", errorText: "Unknown tool." });
        return;
      }
      const outcome = await agent.invoke(action.id, toolCall.input, "agent-dock");
      onActivity?.();
      // Not awaited: awaiting inside onToolCall can deadlock the chat loop.
      addToolOutput({ tool: toolCall.toolName, toolCallId: toolCall.toolCallId, output: outcomeForModel(outcome) });
    },
  });

  const busy = status === "submitted" || status === "streaming";

  return (
    <section className={className} aria-label="Agent dock">
      <div className="sl-glass-strong flex flex-col gap-3 rounded-xl p-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="sl-ticker text-sm font-medium">Agent</h2>
          {messages.length > 0 ? (
            <button type="button" className="sl-ticker text-muted-foreground min-h-9 rounded-lg border px-3 text-xs" onClick={() => setMessages([])}>
              New conversation
            </button>
          ) : null}
        </div>
        {error ? <p role="alert" className="text-sm" style={{ color: "var(--loss)" }} data-testid="dock-error">The agent could not answer: {error.message.slice(0, 160)}</p> : null}

        <ol className="flex max-h-96 flex-col gap-3 overflow-y-auto" aria-live="polite" data-testid="transcript">
          {messages.length === 0 ? <li className="text-muted-foreground text-sm">Ask about positions or bots. Anything that changes something is staged for you.</li> : null}
          {messages.map((m) => (
            <li key={m.id} className="flex flex-col gap-1.5" data-role={m.role}>
              <span className="sl-ticker text-muted-foreground text-xs">{m.role === "user" ? "You" : "Agent"}</span>
              {m.parts.map((part, i) => {
                if (part.type === "text") return <p key={i} className="text-sm whitespace-pre-wrap">{part.text}</p>;
                if (part.type.startsWith("tool-")) {
                  const p = part as { type: string; state: string; input?: unknown; output?: unknown; errorText?: string };
                  return (
                    <details key={i} className="sl-ticker bg-muted/40 rounded-lg px-3 py-2 text-xs" data-testid="trace">
                      <summary className="cursor-pointer">
                        {p.type.slice(5)} <span className="text-muted-foreground">{p.state}</span>
                      </summary>
                      <p className="mt-1 break-all">in {short(p.input ?? {})}</p>
                      {p.output !== undefined ? <p className="break-all">out {short(p.output)}</p> : null}
                      {p.errorText ? <p style={{ color: "var(--loss)" }}>{p.errorText}</p> : null}
                    </details>
                  );
                }
                return null;
              })}
            </li>
          ))}
        </ol>

        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (!input.trim() || busy) return;
            void sendMessage({ text: input });
            setInput("");
          }}
        >
          <label htmlFor="sl-dock-input" className="sr-only">Message the agent</label>
          <input id="sl-dock-input" value={input} onChange={(e) => setInput(e.target.value)} className="bg-background min-h-11 min-w-0 flex-1 rounded-lg border px-3 text-base" autoComplete="off" />
          <button type="submit" disabled={busy} className="sl-ticker min-h-11 rounded-lg border px-4 text-sm font-medium disabled:opacity-50">
            Send
          </button>
        </form>
      </div>
      {approvals}
    </section>
  );
}
