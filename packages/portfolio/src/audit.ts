import { canonical, sha256 } from "./canonical.ts";

export type AuditType =
  | "registered"
  | "invoked"
  | "denied"
  | "invalid"
  | "staged"
  | "challenge"
  | "approved"
  | "rejected"
  | "expired"
  | "failed";

export interface AuditEntry {
  seq: number;
  ts: string;
  type: AuditType;
  caller: "agent" | "human" | "system";
  actionId: string;
  proposalId: string | null;
  detail: string;
  prevHash: string;
  hash: string;
}

const GENESIS = "0".repeat(64);

// Append-only and hash-chained, so a silent edit or a dropped entry shows up in verify().
export class AuditLog {
  #entries: AuditEntry[] = [];
  #tail: Promise<unknown> = Promise.resolve();

  append(input: Omit<AuditEntry, "seq" | "prevHash" | "hash">): Promise<AuditEntry> {
    // Serialised: two appends in the same tick must still chain in call order.
    const next = this.#tail.then(() => this.#write(input));
    this.#tail = next.catch(() => undefined);
    return next;
  }

  async #write(input: Omit<AuditEntry, "seq" | "prevHash" | "hash">): Promise<AuditEntry> {
    const prev = this.#entries[this.#entries.length - 1];
    const prevHash = prev ? prev.hash : GENESIS;
    const seq = this.#entries.length;
    const hash = await sha256(prevHash + canonical({ ...input, seq }));
    const entry: AuditEntry = Object.freeze({ ...input, seq, prevHash, hash });
    this.#entries.push(entry);
    return entry;
  }

  entries(): readonly AuditEntry[] {
    return this.#entries.slice();
  }
}

export async function verifyAudit(entries: readonly AuditEntry[]): Promise<{ ok: boolean; brokenAt: number | null }> {
  let prevHash = GENESIS;
  for (const [i, e] of entries.entries()) {
    const { seq, prevHash: claimedPrev, hash, ...rest } = e;
    const expected = await sha256(prevHash + canonical({ ...rest, seq }));
    if (seq !== i || claimedPrev !== prevHash || hash !== expected) return { ok: false, brokenAt: i };
    prevHash = hash;
  }
  return { ok: true, brokenAt: null };
}
