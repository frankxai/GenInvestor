#!/usr/bin/env bash
# Blank-app install proof. Builds the registry, serves it over HTTP as the @starlight
# namespace, installs from it into a fresh Next app, type-checks, builds, then measures.
# Nothing is deployed: the registry is served from localhost for the length of the job.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
WORK="${RUNNER_TEMP:-$(mktemp -d)}"
OUT="${PROOF_OUT:-$WORK/proof-out}"
PORT=8787
mkdir -p "$OUT"

echo "::group::tokens and series gates"
node --disable-warning=ExperimentalWarning "$ROOT/registry/scripts/tokens.ts" check | tail -1
node --disable-warning=ExperimentalWarning --import "$ROOT/registry/test/register.mjs" --test "$ROOT/registry/test/*.test.ts"
echo "::endgroup::"

echo "::group::no any"
if grep -rnE '(: any\b|as any\b|<any>)' "$ROOT/registry" --include='*.ts' --include='*.tsx' --exclude-dir=node_modules; then
  echo "found any" >&2; exit 1
fi
echo "zero any"
echo "::endgroup::"

echo "::group::build registry"
node --disable-warning=ExperimentalWarning "$ROOT/registry/scripts/core.ts"
node --disable-warning=ExperimentalWarning "$ROOT/registry/scripts/manifest.ts"
(cd "$ROOT" && pnpm dlx shadcn@latest build registry/registry.json --output "$WORK/r")
ls "$WORK/r"
echo "::endgroup::"

python3 -m http.server "$PORT" --directory "$WORK/r" >"$WORK/serve.log" 2>&1 &
SERVER=$!
trap 'kill $SERVER 2>/dev/null || true' EXIT
sleep 1

echo "::group::blank app"
cd "$WORK"
pnpm dlx shadcn@latest init --template next --name proof --defaults --yes
cd proof
node -e '
const fs=require("fs");const c=JSON.parse(fs.readFileSync("components.json","utf8"));
c.registries={"@starlight":"http://127.0.0.1:'"$PORT"'/{name}.json"};
fs.writeFileSync("components.json",JSON.stringify(c,null,2));'
echo "::endgroup::"

echo "::group::install from @starlight"
pnpm dlx shadcn@latest add @starlight/starlight-font-display @starlight/portfolio-page --yes --overwrite
echo "::endgroup::"

echo "::group::typecheck and build"
pnpm exec tsc --noEmit
pnpm build
echo "::endgroup::"

echo "::group::measure"
pnpm add -D playwright
pnpm exec playwright install --with-deps chromium
cp "$ROOT/registry/proof/measure.ts" ./measure.ts
(pnpm start >"$WORK/next.log" 2>&1 &)
for i in $(seq 1 40); do curl -sf http://127.0.0.1:3000/portfolio >/dev/null && break; sleep 1; done
PROOF_OUT="$OUT" node --disable-warning=ExperimentalWarning measure.ts
echo "::endgroup::"

echo "::group::lighthouse (mobile preset, CI runner)"
pnpm dlx lighthouse@latest http://127.0.0.1:3000/portfolio --only-categories=performance,accessibility,best-practices --output=json --output-path="$OUT/lighthouse.json" --chrome-flags="--headless=new --no-sandbox" --quiet
node "$ROOT/registry/scripts/lighthouse-gate.mjs" "$OUT/lighthouse.json"
echo "::endgroup::"
echo "proof complete: $OUT"
