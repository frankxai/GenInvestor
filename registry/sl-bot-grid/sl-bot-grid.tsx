"use client";

import { useEffect, useId, useState } from "react";
import type { MouseEvent as ReactMouseEvent } from "react";
import type { Bot } from "@/lib/starlight/portfolio/adapters";
import type { Challenge, Runtime } from "@/lib/starlight/portfolio/runtime";
import { DWELL_MS, HEALTH_LABEL, STATUS_LABEL, attributionBars, canHalt, formatSigned, reasonProblem, toneOf } from "./model";

type Phase =
  | { kind: "idle" }
  | { kind: "reason" }
  | { kind: "confirm"; challenge: Challenge }
  | { kind: "error"; message: string };

export interface SlBotGridProps {
  bots: Bot[];
  /** The UI holds both surfaces. Hand an agent `runtime.agent` only, never this object. */
  runtime: Pick<Runtime, "agent" | "human">;
  /** Called after a halt lands so the caller can re-read the bots. */
  onChanged?: () => void;
  className?: string;
}

const REFUSAL: Record<string, string> = {
  untrusted_gesture: "Only a real click or tap can confirm this. Nothing was halted.",
  too_fast: "That was too quick to have read the summary. Try again.",
  challenge_expired: "This confirmation expired. Review the halt again.",
};

function refusalMessage(e: unknown): string {
  const code = typeof e === "object" && e !== null && "code" in e ? String((e as { code: unknown }).code) : "";
  return REFUSAL[code] ?? (e instanceof Error ? e.message : String(e));
}

const TONE_COLOR = { gain: "var(--gain)", loss: "var(--loss)", flat: "var(--muted-foreground)" } as const;
const HEALTH_COLOR = { ok: "var(--gain)", degraded: "var(--risk)", down: "var(--loss)" } as const;

function BotCard({ bot, runtime, onChanged }: { bot: Bot; runtime: SlBotGridProps["runtime"]; onChanged?: () => void }) {
  const [phase, setPhase] = useState<Phase>({ kind: "idle" });
  const [reason, setReason] = useState("");
  const [ready, setReady] = useState(false);
  const reasonId = useId();
  const tone = toneOf(bot.pnl);
  const bars = attributionBars(bot);

  // The confirm button waits out the dwell so the summary is on screen before it can be answered.
  useEffect(() => {
    if (phase.kind !== "confirm") return;
    setReady(false);
    const t = setTimeout(() => setReady(true), DWELL_MS + 50);
    return () => clearTimeout(t);
  }, [phase]);

  async function stage(): Promise<void> {
    const problem = reasonProblem(reason);
    if (problem) return setPhase({ kind: "error", message: problem });
    const outcome = await runtime.agent.invoke("bots.halt", { botId: bot.id, reason: reason.trim() }, "ui:bot-grid");
    if (outcome.kind !== "staged") {
      const why = outcome.kind === "denied" ? outcome.reason : outcome.kind === "invalid" ? outcome.errors.join("; ") : outcome.kind === "failed" ? outcome.error : "Unexpected result.";
      return setPhase({ kind: "error", message: why });
    }
    try {
      setPhase({ kind: "confirm", challenge: await runtime.human.beginApproval(outcome.proposal.id) });
    } catch (e) {
      setPhase({ kind: "error", message: e instanceof Error ? e.message : String(e) });
    }
  }

  async function confirm(event: ReactMouseEvent<HTMLButtonElement>): Promise<void> {
    if (phase.kind !== "confirm") return;
    try {
      await runtime.human.approve(phase.challenge, { isTrusted: event.nativeEvent.isTrusted, type: event.type });
      setPhase({ kind: "idle" });
      setReason("");
      onChanged?.();
    } catch (e) {
      setPhase({ kind: "error", message: refusalMessage(e) });
    }
  }

  async function cancel(): Promise<void> {
    if (phase.kind === "confirm") await runtime.human.reject(phase.challenge.proposalId).catch(() => undefined);
    setPhase({ kind: "idle" });
  }

  return (
    <article className="sl-glass-strong flex flex-col gap-3 rounded-xl p-4" aria-label={bot.name} data-bot={bot.id} data-status={bot.status}>
      <header className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="truncate text-sm font-medium">{bot.name}</h3>
          <p className="sl-ticker text-muted-foreground text-xs">{bot.schedule}</p>
        </div>
        <span className="sl-ticker shrink-0 text-xs font-medium" data-testid="status">
          {STATUS_LABEL[bot.status]}
        </span>
      </header>

      <div className="flex items-end justify-between gap-3">
        <span className="sl-ticker text-lg font-medium" style={{ color: TONE_COLOR[tone] }}>
          {formatSigned(bot.pnl)}
        </span>
        <span className="sl-ticker flex items-center gap-1.5 text-xs">
          <span aria-hidden="true" className="inline-block size-2 rounded-full" style={{ background: HEALTH_COLOR[bot.health] }} />
          {HEALTH_LABEL[bot.health]}
        </span>
      </div>

      <ul className="flex flex-col gap-1" aria-label="Profit and loss by asset">
        {bars.map((b) => (
          <li key={b.symbol} className="sl-ticker grid grid-cols-[3.5rem_1fr_5.5rem] items-center gap-2 text-xs">
            <span>{b.symbol}</span>
            <span aria-hidden="true" className="bg-muted h-1.5 overflow-hidden rounded-full">
              <span className="block h-full rounded-full" style={{ width: `${Math.max(4, b.share * 100)}%`, background: TONE_COLOR[toneOf(b.pnl)] }} />
            </span>
            <span className="text-right" style={{ color: TONE_COLOR[toneOf(b.pnl)] }}>
              {formatSigned(b.pnl)}
            </span>
          </li>
        ))}
      </ul>

      {phase.kind === "idle" && (
        <button
          type="button"
          disabled={!canHalt(bot)}
          onClick={() => setPhase({ kind: "reason" })}
          className="sl-ticker min-h-11 rounded-lg border px-3 text-sm font-medium disabled:opacity-50"
          style={{ borderColor: "var(--loss)", color: "var(--loss)" }}
        >
          {canHalt(bot) ? "Halt bot" : "Halted"}
        </button>
      )}

      {phase.kind === "reason" && (
        <div className="flex flex-col gap-2">
          <label htmlFor={reasonId} className="text-muted-foreground text-xs">
            Why halt {bot.name}?
          </label>
          <input
            id={reasonId}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            className="bg-background min-h-11 rounded-lg border px-3 text-base"
            autoComplete="off"
          />
          <div className="flex gap-2">
            <button type="button" onClick={stage} className="sl-ticker min-h-11 flex-1 rounded-lg border px-3 text-sm font-medium" style={{ borderColor: "var(--loss)", color: "var(--loss)" }}>
              Review halt
            </button>
            <button type="button" onClick={() => setPhase({ kind: "idle" })} className="sl-ticker min-h-11 rounded-lg border px-3 text-sm">
              Cancel
            </button>
          </div>
        </div>
      )}

      {phase.kind === "confirm" && (
        <div role="group" aria-label="Confirm halt" className="flex flex-col gap-2">
          <p className="text-sm" data-testid="summary">
            {phase.challenge.summary}
          </p>
          <p className="text-muted-foreground text-xs">Moves no funds. Only you can confirm this.</p>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={!ready}
              onClick={confirm}
              className="sl-ticker min-h-11 flex-1 rounded-lg px-3 text-sm font-medium disabled:opacity-50"
              style={{ background: "var(--loss)", color: "var(--background)" }}
            >
              Confirm halt
            </button>
            <button type="button" onClick={cancel} className="sl-ticker min-h-11 rounded-lg border px-3 text-sm">
              Cancel
            </button>
          </div>
        </div>
      )}

      {phase.kind === "error" && (
        <p role="alert" className="text-sm" style={{ color: "var(--loss)" }}>
          {phase.message}{" "}
          <button type="button" className="underline" onClick={() => setPhase({ kind: "idle" })}>
            Dismiss
          </button>
        </p>
      )}
    </article>
  );
}

export function SlBotGrid({ bots, runtime, onChanged, className }: SlBotGridProps) {
  return (
    <section className={className} aria-label="Bots">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-1">
        {bots.map((bot) => (
          <BotCard key={bot.id} bot={bot} runtime={runtime} onChanged={onChanged} />
        ))}
      </div>
    </section>
  );
}
