"use client";

import { useState } from "react";
import type { Balance } from "@/lib/starlight/portfolio/adapters";
import { reconcile } from "@/lib/starlight/portfolio/reconcile";

const original = { EUR: "4250", USDC: "1795" };
const currencies = ["EUR", "USDC"] as const;

export default function Reconciliation({ balances, asOf }: { balances: Balance[]; asOf: number }) {
  const [values, setValues] = useState(original);
  const account = "Demo cash";
  const book = { account, asOfMs: asOf, balances: balances.map(({ currency, amount }) => ({ currency, amount: String(amount) })) };
  const reference = {
    account, asOfMs: asOf,
    balances: currencies.filter((c) => values[c] !== "").map((currency) => ({ currency, amount: values[currency] })),
  };
  let report;
  try {
    report = reconcile(book, reference, asOf, 300_000);
  } catch {
    report = null;
  }
  return (
    <section aria-label="Cash reconciliation" className="sl-glass-strong mt-4 grid gap-4 rounded-xl p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-medium">Cash reconciliation</h2>
        <span role="status" className="sl-ticker text-sm">{report?.status ?? "Check decimal amounts"}</span>
      </div>
      <p className="text-muted-foreground text-sm">Demo account and sample statement · {new Date(asOf).toISOString().slice(0, 16).replace("T", " ")} UTC</p>
      <div className="overflow-x-auto">
        <table className="sl-ticker w-full text-right text-xs sm:text-sm">
          <thead><tr><th className="text-left">Unit</th><th>Account</th><th>Statement</th><th>Difference</th></tr></thead>
          <tbody>{currencies.map((currency) => {
            const row = report?.rows.find((r) => r.currency === currency);
            const delta = row?.delta;
            return (
              <tr key={currency} className="border-t">
                <th scope="row" className="text-left">{currency}</th>
                <td>{book.balances.find((b) => b.currency === currency)?.amount ?? "Missing"}</td>
                <td className="py-2"><input aria-label={currency + " statement"} inputMode="decimal" maxLength={50}
                  className="w-20 rounded-md border bg-background p-2 text-right sm:w-36"
                  value={values[currency]} onChange={(e) => setValues({ ...values, [currency]: e.target.value })} /></td>
                <td>{delta == null ? (report ? "Missing" : "—") : delta === "0" || delta.startsWith("-") ? delta : "+" + delta}</td>
              </tr>
            );
          })}</tbody>
        </table>
      </div>
      <p className="text-muted-foreground text-sm">Difference is account minus statement in each unit. Edit the sample to compare. Changes stay on this page and never affect holdings.</p>
      <button type="button" className="justify-self-start rounded-full border px-4 py-2 text-sm" onClick={() => setValues(original)}>Reset sample</button>
    </section>
  );
}
