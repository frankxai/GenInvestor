// Canonical JSON and hashing. The risk gate binds an approval to the exact arguments a human saw,
// so two equal inputs must hash equal regardless of key order, and a mutated input must not.

export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

export function canonical(value: unknown): string {
  if (value === null) return "null";
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new Error("canonical: non-finite number");
    return JSON.stringify(value);
  }
  if (typeof value === "string" || typeof value === "boolean") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (typeof value === "object") {
    const obj = value as Record<string, unknown>;
    const keys = Object.keys(obj)
      .filter((k) => obj[k] !== undefined)
      .sort();
    return `{${keys.map((k) => `${JSON.stringify(k)}:${canonical(obj[k])}`).join(",")}}`;
  }
  throw new Error(`canonical: unsupported type ${typeof value}`);
}

export async function sha256(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text);
  const digest = await globalThis.crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

// A deep, frozen, JSON-only copy. Stored proposal inputs go through this so a caller cannot mutate
// them after staging and slip a different payload past an approval.
export function freezeJson<T>(value: T): T {
  const copy = JSON.parse(canonical(value)) as T;
  const walk = (v: unknown): void => {
    if (v !== null && typeof v === "object") {
      Object.freeze(v);
      for (const child of Object.values(v as Record<string, unknown>)) walk(child);
    }
  };
  walk(copy);
  return copy;
}
