// Prints the Lighthouse numbers and fails under the budget. The run is Lighthouse's default mobile
// preset on a shared CI runner with no GPU, so these are floors for that environment, not laptop numbers.
import { readFileSync, writeFileSync } from "node:fs";

const BUDGET = { performance: 0.5, accessibility: 0.9, "best-practices": 0.9 };
const file = process.argv[2];
const lhr = JSON.parse(readFileSync(file, "utf8"));
const scores = Object.fromEntries(Object.entries(lhr.categories).map(([k, v]) => [k, v.score]));
const audits = lhr.audits;
const num = (id) => (audits[id]?.numericValue === undefined ? null : Math.round(audits[id].numericValue * 10) / 10);
const summary = {
  runner: "ci",
  preset: "mobile",
  scores,
  fcp_ms: num("first-contentful-paint"),
  lcp_ms: num("largest-contentful-paint"),
  tbt_ms: num("total-blocking-time"),
  cls: num("cumulative-layout-shift"),
  budget: BUDGET,
};
writeFileSync(file.replace(/\.json$/, ".summary.json"), `${JSON.stringify(summary, null, 2)}\n`);
console.log(JSON.stringify(summary));
const failed = Object.entries(BUDGET).filter(([k, min]) => (scores[k] ?? 0) < min);
if (failed.length > 0) {
  console.error(`Lighthouse under budget: ${failed.map(([k, min]) => `${k} ${scores[k]} < ${min}`).join(", ")}`);
  process.exit(1);
}
