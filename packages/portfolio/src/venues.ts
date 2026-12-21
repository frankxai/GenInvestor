// Server-only. Keep out of the registry's browser entry point.
import { createPrivateKey, randomUUID, sign } from "node:crypto";
import type { PortfolioAdapter } from "./adapters.ts";
import { VenueError } from "./coinbase.ts";

type Env = Record<string, string | undefined>;
const ETORO = "https://public-api.etoro.com/api/v1/trading/info/real/pnl";
const BALANCES = "/api/1.0/balances";
const REVX = "https://revx.revolut.com" + BALANCES;

function required(env: Env, name: string): string {
  const value = env[name]?.trim();
  if (!value) throw new VenueError("missing_config", name + " is required.");
  return value;
}

function invalid(): never {
  throw new VenueError("bad_response", "Invalid venue balance response.");
}

async function read(url: typeof ETORO | typeof REVX, headers: Record<string, string>, request: typeof fetch): Promise<unknown> {
  const response = await request(url, {
    method: "GET", redirect: "error", cache: "no-store",
    headers: { Accept: "application/json", ...headers },
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw new VenueError("http_error", "Venue answered " + response.status);
  return response.json().catch(invalid);
}

async function getPositions(): Promise<never> {
  throw new VenueError("unsupported", "Priced positions require verified instrument, quote and cost basis data.");
}

// eToro reports account credit without a currency on this field. Require the operator
// to verify the denomination. Never add unrealized P&L or mirror cash to credit.
export function etoroFromEnv(env: Env, request = fetch): PortfolioAdapter {
  const apiKey = required(env, "ETORO_API_KEY");
  const userKey = required(env, "ETORO_USER_KEY");
  const currency = required(env, "ETORO_CREDIT_CURRENCY");
  if (!/^[A-Z]{3}$/.test(currency)) throw new VenueError("missing_config", "Invalid credit currency.");
  return {
    id: "etoro", getPositions,
    async getBalances() {
      const data = await read(ETORO, {
        "x-api-key": apiKey, "x-user-key": userKey, "x-request-id": randomUUID(),
      }, request) as { clientPortfolio?: { credit?: unknown } } | null;
      const amount = data?.clientPortfolio?.credit;
      if (typeof amount !== "number" || !Number.isFinite(amount)) invalid();
      return [{ currency, amount }];
    },
  };
}

export function revolutXFromEnv(env: Env, request = fetch, now = Date.now): PortfolioAdapter {
  const apiKey = required(env, "REVX_API_KEY");
  const pem = required(env, "REVX_PRIVATE_KEY");
  const key = (() => {
    try {
      return createPrivateKey(pem.replaceAll("\\n", "\n"));
    } catch {
      throw new VenueError("missing_config", "Expected an Ed25519 PEM key.");
    }
  })();
  if (key.asymmetricKeyType !== "ed25519") throw new VenueError("missing_config", "Expected Ed25519.");
  return {
    id: "revolut-x", getPositions,
    async getBalances() {
      const timestamp = String(now());
      const message = Buffer.from(timestamp + "GET" + BALANCES);
      const data = await read(REVX, {
        "X-Revx-API-Key": apiKey, "X-Revx-Timestamp": timestamp,
        "X-Revx-Signature": sign(null, message, key).toString("base64"),
      }, request);
      if (!Array.isArray(data)) invalid();
      const seen = new Set<string>();
      return data.map((row: unknown) => {
        const { currency, total } = (row ?? {}) as { currency?: unknown; total?: unknown };
        if (typeof currency !== "string" || !/^[A-Z0-9]+$/.test(currency) || seen.has(currency)) invalid();
        seen.add(currency);
        if (typeof total !== "string" || !/^-?\d+(?:\.\d+)?$/.test(total)) invalid();
        const amount = Number(total);
        if (!Number.isFinite(amount)) invalid();
        return { currency, amount };
      });
    },
  };
}
