// The action registry and its risk gate.
//
// The rule this file exists to enforce, in code and not in a prompt:
//   read     runs freely.
//   propose  runs a pure draft and stages a card a human can accept or dismiss.
//   execute  never runs for an agent. It is staged, and its handler runs only when the human
//            surface completes a challenge: a single-use nonce, bound to the exact arguments the
//            human was shown, answered with a trusted user gesture.
//
// The agent surface has no way to reach the human surface. Hand `runtime.agent` to the MCP bridge
// and the agent dock; keep `runtime.human` in the UI event handlers.

import { validate } from "../../contracts/src/validate.ts";
import type { Schema } from "../../contracts/src/validate.ts";
import { AuditLog } from "./audit.ts";
import type { AuditEntry, AuditType } from "./audit.ts";
import { canonical, freezeJson, sha256 } from "./canonical.ts";
import type { Json } from "./canonical.ts";

export type Risk = "read" | "propose" | "execute";
export type Verdict = "allow" | "human_gate" | "block";
export type Args = { [key: string]: Json };

export interface ActionDef {
  id: string;
  description: string;
  inputSchema: Schema;
  risk: Risk;
  /** Plain-language effect shown to the human before they approve. Required for `execute`. */
  summarize?: (input: Args) => string;
  handler: (input: Args) => Json | Promise<Json>;
}

export interface ActionDescriptor {
  id: string;
  description: string;
  inputSchema: Schema;
  risk: Risk;
}

export interface GateRequest {
  actionId: string;
  risk: Risk;
  caller: "agent" | "human";
}
export type Gate = (request: GateRequest) => Verdict;

export type ProposalStatus = "pending" | "executing" | "approved" | "rejected" | "expired" | "failed";

export interface Proposal {
  id: string;
  actionId: string;
  risk: "propose" | "execute";
  input: Args;
  inputHash: string;
  summary: string;
  draft: Json | null;
  status: ProposalStatus;
  createdAt: string;
  expiresAt: string;
  decidedAt: string | null;
  result: Json | null;
  error: string | null;
}

export type InvokeOutcome =
  | { kind: "result"; value: Json }
  | { kind: "staged"; proposal: Proposal }
  | { kind: "denied"; reason: string }
  | { kind: "invalid"; errors: string[] }
  | { kind: "failed"; error: string };

export interface Challenge {
  proposalId: string;
  nonce: string;
  inputHash: string;
  summary: string;
  issuedAt: string;
  expiresAt: string;
}

export interface Gesture {
  /** `event.isTrusted` from the DOM event that answered the challenge. */
  isTrusted: boolean;
  type: string;
}

export interface AgentSurface {
  list(): ActionDescriptor[];
  invoke(actionId: string, input: unknown, origin?: string): Promise<InvokeOutcome>;
  proposals(): Proposal[];
}

export interface HumanSurface {
  beginApproval(proposalId: string): Promise<Challenge>;
  approve(challenge: Challenge, gesture: Gesture): Promise<Proposal>;
  reject(proposalId: string): Promise<Proposal>;
  proposals(): Proposal[];
}

export interface RuntimeOptions {
  gate?: Gate;
  now?: () => Date;
  /** Time a challenge must be on screen before it can be answered. Guards against accidental double-clicks. */
  minDwellMs?: number;
  challengeTtlMs?: number;
  proposalTtlMs?: number;
  maxPending?: number;
}

export interface Runtime {
  register(def: ActionDef): void;
  agent: AgentSurface;
  human: HumanSurface;
  audit(): readonly AuditEntry[];
}

export class ApprovalError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "ApprovalError";
    this.code = code;
  }
}

/** Wall-clock anchored once, then advanced by a monotonic timer, so a clock change cannot shorten a dwell or stretch a challenge. */
function monotonicNow(): () => Date {
  const base = Date.now();
  const t0 = performance.now();
  return () => new Date(base + (performance.now() - t0));
}

const ID_PATTERN = /^[a-z][a-z0-9_.-]{1,63}$/;
const RISKS: readonly Risk[] = ["read", "propose", "execute"];
const TRUSTED_GESTURES = new Set(["click", "pointerup", "keydown", "keyup"]);
const RANK: Record<Verdict, number> = { allow: 0, human_gate: 1, block: 2 };
const FLOOR: Record<Risk, Verdict> = { read: "allow", propose: "allow", execute: "human_gate" };

/** A gate can tighten a risk class, never loosen it below its floor. A broken gate blocks. */
export function effectiveVerdict(gate: Gate, request: GateRequest): Verdict {
  let verdict: Verdict;
  try {
    verdict = gate(request);
  } catch {
    return "block";
  }
  if (!(verdict in RANK)) return "block";
  const floor = FLOOR[request.risk];
  return RANK[verdict] >= RANK[floor] ? verdict : floor;
}

export const defaultGate: Gate = ({ risk }) => FLOOR[risk];

interface Pending {
  proposalId: string;
  inputHash: string;
  issuedAt: number;
  expiresAt: number;
}

class PortfolioRuntime {
  #actions = new Map<string, ActionDef>();
  #proposals = new Map<string, Proposal>();
  #challenges = new Map<string, Pending>();
  #log = new AuditLog();
  #gate: Gate;
  #now: () => Date;
  #minDwellMs: number;
  #challengeTtlMs: number;
  #proposalTtlMs: number;
  #maxPending: number;

  constructor(options: RuntimeOptions) {
    this.#gate = options.gate ?? defaultGate;
    this.#now = options.now ?? monotonicNow();
    this.#minDwellMs = options.minDwellMs ?? 600;
    this.#challengeTtlMs = options.challengeTtlMs ?? 60_000;
    this.#proposalTtlMs = options.proposalTtlMs ?? 15 * 60_000;
    this.#maxPending = options.maxPending ?? 25;
  }

  register = (def: ActionDef): void => {
    if (!ID_PATTERN.test(def.id)) throw new Error(`register: invalid action id "${def.id}"`);
    if (this.#actions.has(def.id)) throw new Error(`register: duplicate action "${def.id}"`);
    if (!RISKS.includes(def.risk)) throw new Error(`register: ${def.id} has no valid risk class`);
    if (def.risk === "execute" && !def.summarize) throw new Error(`register: ${def.id} is execute and needs summarize()`);
    const schema = def.inputSchema;
    if (schema.type !== "object" || schema.additionalProperties !== false) {
      throw new Error(`register: ${def.id} inputSchema must be an object with additionalProperties:false`);
    }
    validate(schema, {}); // throws on a keyword the validator does not enforce
    this.#actions.set(def.id, Object.freeze({ ...def, inputSchema: freezeJson(schema) }));
    void this.#audit("registered", "system", def.id, null, def.risk);
  };

  list = (): ActionDescriptor[] =>
    [...this.#actions.values()].map(({ id, description, inputSchema, risk }) => ({ id, description, inputSchema, risk }));

  invoke = async (actionId: string, input: unknown, origin = "agent"): Promise<InvokeOutcome> => {
    const action = this.#actions.get(actionId);
    if (!action) return this.#deny(actionId, "unknown action");
    // Validate the exact JSON snapshot that the handler or the proposal will receive.
    let snapshot: Args;
    try {
      snapshot = freezeJson(input) as Args;
    } catch {
      await this.#audit("invalid", "agent", actionId, null, "input is not plain JSON");
      return { kind: "invalid", errors: ["input is not plain JSON"] };
    }
    const errors = validate(action.inputSchema, snapshot);
    if (errors.length > 0) {
      await this.#audit("invalid", "agent", actionId, null, errors.join("; "));
      return { kind: "invalid", errors };
    }
    const verdict = effectiveVerdict(this.#gate, { actionId, risk: action.risk, caller: "agent" });
    if (verdict === "block") return this.#deny(actionId, "blocked by gate");
    if (action.risk !== "execute" && verdict !== "allow") return this.#deny(actionId, "gate requires a human for this action");
    const args = snapshot;
    if (action.risk === "read") return this.#runRead(action, args);
    return this.#stage(action, args, origin);
  };

  async #runRead(action: ActionDef, args: Args): Promise<InvokeOutcome> {
    try {
      const value = await action.handler(freezeJson(args));
      await this.#audit("invoked", "agent", action.id, null, "read");
      return { kind: "result", value };
    } catch (error) {
      return this.#fail(action.id, null, error);
    }
  }

  async #stage(action: ActionDef, args: Args, origin: string): Promise<InvokeOutcome> {
    this.#sweep();
    const pending = [...this.#proposals.values()].filter((p) => p.status === "pending").length;
    if (pending >= this.#maxPending) return this.#deny(action.id, "too many pending proposals; a human must clear some first");
    const input = freezeJson(args);
    let draft: Json | null = null;
    if (action.risk === "propose") {
      try {
        draft = await action.handler(input);
      } catch (error) {
        return this.#fail(action.id, null, error);
      }
    }
    const now = this.#now();
    const proposal: Proposal = {
      id: globalThis.crypto.randomUUID(),
      actionId: action.id,
      risk: action.risk as "propose" | "execute",
      input,
      inputHash: await sha256(canonical({ actionId: action.id, input })),
      summary: action.summarize ? action.summarize(input) : action.description,
      draft,
      status: "pending",
      createdAt: now.toISOString(),
      expiresAt: new Date(now.getTime() + this.#proposalTtlMs).toISOString(),
      decidedAt: null,
      result: null,
      error: null,
    };
    this.#proposals.set(proposal.id, proposal);
    await this.#audit("staged", "agent", action.id, proposal.id, `${action.risk} via ${origin}`);
    return { kind: "staged", proposal: this.#view(proposal) };
  }

  beginApproval = async (proposalId: string): Promise<Challenge> => {
    const proposal = this.#openProposal(proposalId);
    const issuedAt = this.#now().getTime();
    const expiresAt = issuedAt + this.#challengeTtlMs;
    const nonce = globalThis.crypto.randomUUID();
    for (const [key, value] of this.#challenges) if (value.proposalId === proposalId) this.#challenges.delete(key);
    this.#challenges.set(nonce, { proposalId, inputHash: proposal.inputHash, issuedAt, expiresAt });
    await this.#audit("challenge", "human", proposal.actionId, proposalId, "issued");
    return {
      proposalId,
      nonce,
      inputHash: proposal.inputHash,
      summary: proposal.summary,
      issuedAt: new Date(issuedAt).toISOString(),
      expiresAt: new Date(expiresAt).toISOString(),
    };
  };

  approve = async (challenge: Challenge, gesture: Gesture): Promise<Proposal> => {
    if (gesture.isTrusted !== true || !TRUSTED_GESTURES.has(gesture.type)) {
      throw new ApprovalError("untrusted_gesture", "approval needs a trusted user gesture");
    }
    // Everything below up to the status flip is synchronous: the nonce is consumed and the proposal
    // is claimed before any await, so two concurrent approvals cannot both reach the handler.
    const stored = this.#challenges.get(challenge.nonce);
    if (!stored) throw new ApprovalError("unknown_challenge", "challenge is unknown or already used");
    this.#challenges.delete(challenge.nonce);
    const now = this.#now().getTime();
    if (now > stored.expiresAt) throw new ApprovalError("challenge_expired", "challenge expired; begin again");
    if (now - stored.issuedAt < this.#minDwellMs) throw new ApprovalError("too_fast", "answered before the summary could be read");
    const proposal = this.#openProposal(stored.proposalId);
    if (challenge.inputHash !== proposal.inputHash || stored.inputHash !== proposal.inputHash) {
      throw new ApprovalError("hash_mismatch", "the arguments changed after the challenge was issued");
    }
    proposal.status = "executing";
    return this.#complete(proposal);
  };

  async #complete(proposal: Proposal): Promise<Proposal> {
    const action = this.#actions.get(proposal.actionId);
    const verdict = action ? effectiveVerdict(this.#gate, { actionId: action.id, risk: action.risk, caller: "human" }) : "block";
    const errors = action ? validate(action.inputSchema, proposal.input) : ["action no longer registered"];
    if (!action || verdict === "block" || errors.length > 0) {
      return this.#settle(proposal, "failed", { error: verdict === "block" ? "blocked by gate" : errors.join("; ") });
    }
    if (proposal.risk === "propose") return this.#settle(proposal, "approved", {});
    try {
      return await this.#settle(proposal, "approved", { result: await action.handler(proposal.input) });
    } catch (error) {
      return this.#settle(proposal, "failed", { error: error instanceof Error ? error.message : String(error) });
    }
  }

  reject = async (proposalId: string): Promise<Proposal> => {
    const proposal = this.#openProposal(proposalId);
    return this.#settle(proposal, "rejected", {});
  };

  proposals = (): Proposal[] => {
    this.#sweep();
    return [...this.#proposals.values()].map((p) => this.#view(p));
  };

  audit = (): readonly AuditEntry[] => this.#log.entries();

  #openProposal(id: string): Proposal {
    this.#sweep();
    const proposal = this.#proposals.get(id);
    if (!proposal) throw new ApprovalError("unknown_proposal", "no such proposal");
    if (proposal.status !== "pending") throw new ApprovalError("not_pending", `proposal is ${proposal.status}`);
    return proposal;
  }

  #sweep(): void {
    const now = this.#now().getTime();
    for (const p of this.#proposals.values()) {
      if (p.status === "pending" && now > Date.parse(p.expiresAt)) {
        p.status = "expired";
        p.decidedAt = this.#now().toISOString();
        void this.#audit("expired", "system", p.actionId, p.id, "timed out");
      }
    }
    for (const [nonce, c] of this.#challenges) if (now > c.expiresAt) this.#challenges.delete(nonce);
  }

  async #settle(proposal: Proposal, status: ProposalStatus, extra: { result?: Json; error?: string }): Promise<Proposal> {
    proposal.status = status;
    proposal.decidedAt = this.#now().toISOString();
    proposal.result = extra.result ?? null;
    proposal.error = extra.error ?? null;
    const type: AuditType = status === "approved" ? "approved" : status === "rejected" ? "rejected" : "failed";
    await this.#audit(type, "human", proposal.actionId, proposal.id, proposal.error ?? status);
    return this.#view(proposal);
  }

  #view(proposal: Proposal): Proposal {
    return Object.freeze({ ...proposal });
  }

  async #deny(actionId: string, reason: string): Promise<InvokeOutcome> {
    await this.#audit("denied", "agent", actionId, null, reason);
    return { kind: "denied", reason };
  }

  async #fail(actionId: string, proposalId: string | null, error: unknown): Promise<InvokeOutcome> {
    const message = error instanceof Error ? error.message : String(error);
    await this.#audit("failed", "agent", actionId, proposalId, message);
    return { kind: "failed", error: message };
  }

  #audit(type: AuditType, caller: AuditEntry["caller"], actionId: string, proposalId: string | null, detail: string): Promise<AuditEntry> {
    return this.#log.append({ ts: this.#now().toISOString(), type, caller, actionId, proposalId, detail });
  }
}

export function createRuntime(options: RuntimeOptions = {}): Runtime {
  const core = new PortfolioRuntime(options);
  const agent: AgentSurface = Object.freeze({ list: core.list, invoke: core.invoke, proposals: core.proposals });
  const human: HumanSurface = Object.freeze({
    beginApproval: core.beginApproval,
    approve: core.approve,
    reject: core.reject,
    proposals: core.proposals,
  });
  return Object.freeze({ register: core.register, agent, human, audit: core.audit });
}
