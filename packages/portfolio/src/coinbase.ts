// Read-only Coinbase Advanced Trade adapter. Server-only: it signs with a private key from the
// environment, so it must never be imported by a client component.
//
// Read-only is enforced in code. The only HTTP verb this module can produce is GET, against one
// pinned host, and the path must come from the allow-list below. A key with trade scope would still
// be unable to place an order through this module.
//
// Auth and response shapes follow the Coinbase Advanced Trade docs (checked 2026-12-21): ES256 JWT
// with claims iss "cdp", sub = key name, uri = "GET api.coinbase.com/<path>", 120 s lifetime, and a
// random nonce in the header.

import { createPrivateKey, randomBytes, sign } from "node:crypto";
import type { Balance, PortfolioAdapter, Position } from "./adapters";

const HOST = "api.coinbase.com";
const ALLOWED_PATHS: ReadonlySet<string> = new Set(["/api/v3/brokerage/accounts"]);
const MAX_PAGES = 20;
const TOKEN_TTL_S = 120;

export class VenueError extends Error {
  readonly code: "forbidden_request" | "http_error" | "bad_response" | "unsupported" | "missing_config";
  constructor(code: VenueError["code"], message: string) {
    super(message);
    this.name = "VenueError";
    this.code = code;
  }
}

export type CoinbaseConfig = {
  /** "organizations/{org}/apiKeys/{id}". Read it from the environment, never from source. */
  keyName: string;
  /** PEM EC private key. Newlines may arrive as the two characters backslash and n. */
  privateKeyPem: string;
  fetch?: typeof fetch;
  now?: () => number;
};

const b64url = (b: Buffer | string): string => Buffer.from(b).toString("base64url");

export function signJwt(cfg: Pick<CoinbaseConfig, "keyName" | "privateKeyPem">, uri: string, nowMs: number): string {
  const nbf = Math.floor(nowMs / 1000);
  const header = { alg: "ES256", typ: "JWT", kid: cfg.keyName, nonce: randomBytes(16).toString("hex") };
  const claims = { iss: "cdp", nbf, exp: nbf + TOKEN_TTL_S, sub: cfg.keyName, uri };
  const body = `${b64url(JSON.stringify(header))}.${b64url(JSON.stringify(claims))}`;
  const key = createPrivateKey(cfg.privateKeyPem.replaceAll("\\n", "\n"));
  const sig = sign("sha256", Buffer.from(body), { key, dsaEncoding: "ieee-p1363" });
  return `${body}.${b64url(sig)}`;
}

type Money = { value?: unknown; currency?: unknown };
type AccountRow = { currency?: unknown; available_balance?: Money; hold?: Money; active?: unknown };
type AccountsPage = { accounts?: AccountRow[]; has_next?: unknown; cursor?: unknown };

const asNumber = (v: unknown): number => {
  const n = typeof v === "string" ? Number(v) : NaN;
  if (!Number.isFinite(n)) throw new VenueError("bad_response", "A balance was not a finite number.");
  return n;
};

export function createCoinbaseAdapter(cfg: CoinbaseConfig): PortfolioAdapter {
  const doFetch = cfg.fetch ?? fetch;
  const now = cfg.now ?? Date.now;

  async function get(path: string, query: Record<string, string>): Promise<unknown> {
    if (!ALLOWED_PATHS.has(path)) throw new VenueError("forbidden_request", `Path is not on the read-only allow-list: ${path}`);
    const qs = new URLSearchParams(query).toString();
    const token = signJwt(cfg, `GET ${HOST}${path}`, now());
    const res = await doFetch(`https://${HOST}${path}${qs ? `?${qs}` : ""}`, {
      method: "GET",
      redirect: "error",
      headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
    });
    if (!res.ok) throw new VenueError("http_error", `Coinbase answered ${res.status}.`);
    return res.json();
  }

  return {
    id: "coinbase",
    async getBalances(): Promise<Balance[]> {
      const out: Balance[] = [];
      let cursor = "";
      for (let page = 0; page < MAX_PAGES; page++) {
        const data = (await get("/api/v3/brokerage/accounts", { limit: "250", ...(cursor ? { cursor } : {}) })) as AccountsPage;
        for (const a of data.accounts ?? []) {
          if (typeof a.currency !== "string" || a.active === false) continue;
          const amount = asNumber(a.available_balance?.value) + (a.hold?.value === undefined ? 0 : asNumber(a.hold.value));
          if (amount > 0) out.push({ currency: a.currency, amount });
        }
        if (data.has_next !== true) return out;
        if (typeof data.cursor !== "string" || data.cursor === "") throw new VenueError("bad_response", "has_next without a cursor.");
        cursor = data.cursor;
      }
      throw new VenueError("bad_response", `More than ${MAX_PAGES} pages of accounts.`);
    },
    async getPositions(): Promise<Position[]> {
      // Accounts carry no cost basis and no price. Inventing them would put fake numbers on a money screen.
      throw new VenueError("unsupported", "Coinbase accounts do not carry cost basis; positions are not available from this adapter.");
    },
  };
}

export function coinbaseFromEnv(env: Record<string, string | undefined>): PortfolioAdapter {
  const keyName = env.COINBASE_KEY_NAME;
  const privateKeyPem = env.COINBASE_PRIVATE_KEY;
  if (!keyName || !privateKeyPem) throw new VenueError("missing_config", "COINBASE_KEY_NAME and COINBASE_PRIVATE_KEY are not set.");
  return createCoinbaseAdapter({ keyName, privateKeyPem });
}
