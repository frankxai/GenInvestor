"use client";

import { useEffect, useState } from "react";
import type { Challenge, HumanSurface, Proposal } from "@/lib/starlight/portfolio/runtime";

const DWELL_MS = 650;

function Card({ proposal, human, onSettled }: { proposal: Proposal; human: HumanSurface; onSettled: () => void }) {
  const [challenge, setChallenge] = useState<Challenge | null>(null);
  const [ready, setReady] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!challenge) return;
    setReady(false);
    const t = setTimeout(() => setReady(true), DWELL_MS);
    return () => clearTimeout(t);
  }, [challenge]);

  const guard = async (work: () => Promise<unknown>): Promise<void> => {
    if (busy) return;
    setBusy(true);
    try {
      await work();
      onSettled();
    } catch (e) {
      // An expired or refused challenge is dead. Drop it so Review comes back and issues a fresh one.
      setChallenge(null);
      setNote(e instanceof Error ? e.message : String(e));
      onSettled(); // the proposal may have expired too, so re-read the list
    } finally {
      setBusy(false);
    }
  };

  return (
    <li className="sl-glass-strong flex flex-col gap-2 rounded-xl p-4" data-proposal={proposal.id} data-risk={proposal.risk}>
      <p className="sl-ticker text-muted-foreground text-xs">{proposal.risk === "execute" ? "Needs your confirmation" : "Suggestion"}</p>
      <p className="text-sm" data-testid="proposal-summary">{proposal.summary}</p>
      {proposal.draft ? <p className="sl-ticker text-muted-foreground text-xs break-all">{JSON.stringify(proposal.draft)}</p> : null}
      <div className="flex gap-2">
        {proposal.risk === "execute" && !challenge ? (
          <button type="button" disabled={busy} className="sl-ticker min-h-11 flex-1 rounded-lg border px-3 text-sm font-medium disabled:opacity-50" onClick={() => void guard(async () => setChallenge(await human.beginApproval(proposal.id)))}>
            Review
          </button>
        ) : null}
        {challenge ? (
          <button
            type="button"
            disabled={!ready || busy}
            className="sl-ticker min-h-11 flex-1 rounded-lg px-3 text-sm font-medium disabled:opacity-50"
            style={{ background: "var(--loss)", color: "var(--background)" }}
            onClick={(e) => void guard(() => human.approve(challenge, { isTrusted: e.nativeEvent.isTrusted, type: e.type }))}
          >
            Confirm
          </button>
        ) : null}
        <button type="button" className="sl-ticker min-h-11 rounded-lg border px-3 text-sm" onClick={() => void guard(() => human.reject(proposal.id))}>
          Dismiss
        </button>
      </div>
      {note ? <p role="alert" className="text-sm" style={{ color: "var(--loss)" }}>{note}</p> : null}
    </li>
  );
}

/** Pending proposals from the agent. `version` changes whenever the page wants a re-read. */
export function SlApprovalCards({ human, version = 0, onSettled }: { human: HumanSurface; version?: number; onSettled?: () => void }) {
  const [, tick] = useState(0);
  const pending = human.proposals().filter((p) => p.status === "pending");
  void version;
  if (pending.length === 0) return null;
  return (
    <ul className="mt-3 flex flex-col gap-3" aria-label="Waiting for you" data-testid="approvals">
      {pending.map((p) => (
        <Card key={p.id} proposal={p} human={human} onSettled={() => { tick((n) => n + 1); onSettled?.(); }} />
      ))}
    </ul>
  );
}
