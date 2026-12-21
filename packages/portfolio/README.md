# Read-only venue balances

Import the factories from `src/venues.ts` in server code only. Pass the server environment as the first argument. Use read-only credentials. Tests inject a fake fetch as the second argument and never contact either venue.

| Factory | Environment variables | What the number means |
| --- | --- | --- |
| etoroFromEnv | ETORO_API_KEY, ETORO_USER_KEY, ETORO_CREDIT_CURRENCY | Account credit in the verified denomination. Confirm the three-letter currency against the account before configuration. Excludes P&L. |
| revolutXFromEnv | REVX_API_KEY, REVX_PRIVATE_KEY | Total by asset including locked and staked amounts. The key must be an Ed25519 PEM. Escaped newlines work. |

Both adapters reject unpriced positions with `VenueError("unsupported", …)`. The single numeric balance is for display, unsuitable for ledger arithmetic. The portfolio screen remains simulated. Its context adds balances at par and labels the result EUR. Before connecting any venue, add instrument mapping, cost basis, timestamped FX and asset quotes, and explicit handling for missing prices. Never sum different currencies or count an asset as both cash and a position.

## Contracts

- [eToro account P&L and portfolio](https://api-portal.etoro.com/api-reference/trading--real/get-account-pnl-and-portfolio-details)
- [Revolut X authentication](https://developer.revolut.com/docs/guides/crypto-exchange/get-started/authenticate-requests)
- [Revolut X balances schema](https://developer.revolut.com/docs/api/revolut-x-crypto-exchange.yml)

Run `node --test "packages/portfolio/test/*.test.ts"` from the repository root with Node 24.

## Cash reconciliation

Open /portfolio and select Reconcile cash. The demo reads the mock account and compares it with a separate sample statement at the fixture timestamp. The sample is short 5 USDC. Change 1795 to 1800 to see a match or clear a value to see an incomplete statement. Reset restores the sample. This view only changes local input state.

For server use, pass two statements for the same account to `reconcile(book, reference, nowMs, maxAgeMs)`. The caller supplies authoritative timestamps, a freshness window and original decimal strings. The comparison preserves up to 18 fractional places and returns account minus statement in each native unit. Never round a venue amount through a JavaScript number before exact reconciliation. A balance adapter intended for screen display cannot recover lost digits. Use lossless source data for real statements.

A matched cash check covers only the supplied units and timestamps. It does not certify position valuation, cost basis or FX. No live statement import or credentials are enabled in the page.
