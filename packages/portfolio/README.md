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
