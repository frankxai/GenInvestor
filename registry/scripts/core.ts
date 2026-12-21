// Copies the portfolio spine from packages/portfolio into registry/core with the imports a
// Next app can resolve: no ".ts" suffix, and the contracts validator beside it. The package stays
// the single source; registry/core is generated and ignored.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";

const root = new URL("../../", import.meta.url);
const out = new URL("../core/", import.meta.url);
mkdirSync(out, { recursive: true });

export const CORE_FILES = ["canonical", "audit", "runtime", "adapters", "context", "reconcile", "actions"] as const;

export function rewrite(source: string): string {
  return source
    .replaceAll('"../../contracts/src/validate.ts"', '"./validate"')
    .replace(/from "(\.\/[a-z-]+)\.ts"/g, 'from "$1"');
}

for (const name of CORE_FILES) {
  writeFileSync(new URL(`${name}.ts`, out), rewrite(readFileSync(new URL(`packages/portfolio/src/${name}.ts`, root), "utf8")));
}
writeFileSync(new URL("validate.ts", out), readFileSync(new URL("packages/contracts/src/validate.ts", root), "utf8"));
console.log(`registry/core: ${CORE_FILES.length + 1} files`);
