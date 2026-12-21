// Native units only. Keep decimals as strings across the JSON boundary.
export type Statement = {
  account: string;
  asOfMs: number;
  balances: readonly { currency: string; amount: string }[];
};

function index(statement: Statement) {
  const values = new Map<string, string>();
  for (const { currency, amount } of statement.balances) {
    if (typeof currency !== "string" || !/^[A-Z0-9]{1,20}$/.test(currency) || values.has(currency))
      throw new Error("Expected one entry per currency.");
    if (typeof amount !== "string" || !/^-?\d{1,30}(?:\.\d{1,18})?$/.test(amount))
      throw new Error("Use a decimal amount with up to 18 fractional digits.");
    values.set(currency, amount);
  }
  return values;
}

function difference(left: string, right: string): string {
  const units = (s: string) => {
    const [whole, fraction = ""] = s.split(".");
    return BigInt(whole + fraction.padEnd(18, "0"));
  };
  const delta = units(left) - units(right);
  const digits = delta.toString().replace("-", "").padStart(19, "0");
  const fraction = digits.slice(-18).replace(/0+$/, "");
  return (delta < 0 ? "-" : "") + digits.slice(0, -18) + (fraction ? "." + fraction : "");
}

export function reconcile(book: Statement, reference: Statement, nowMs: number, maxAgeMs: number) {
  if (!book.account.trim() || book.account !== reference.account) throw new Error("Account mismatch.");
  if (![book.asOfMs, reference.asOfMs, nowMs, maxAgeMs].every(Number.isSafeInteger) || maxAgeMs < 0)
    throw new Error("Invalid time or freshness policy.");
  const a = index(book);
  const b = index(reference);
  const stale = [book, reference].some((s) => s.asOfMs > nowMs || nowMs - s.asOfMs > maxAgeMs);
  const rows = [...new Set([...a.keys(), ...b.keys()])].sort().map((currency) => {
    const actual = a.get(currency);
    const expected = b.get(currency);
    const delta = actual === undefined || expected === undefined ? null : difference(actual, expected);
    return { currency, actual, expected, delta };
  });
  const status = stale ? "Check timestamps"
    : !rows.length || rows.some((r) => r.delta === null) ? "Incomplete"
    : rows.some((r) => r.delta !== "0") ? "Difference found" : "Matched";
  return { status, rows };
}
