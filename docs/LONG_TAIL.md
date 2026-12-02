# Long Tail · Market invoice agent

A freelancer can agree on a price in SOL and collect a fixed amount of devnet USDC. The agent fetches both USD prices, checks freshness and the merchant’s USDC peg tolerance, and either creates a referenced Solana Pay request or holds it. The fixed USDC amount remains the amount payable on the issued invoice. This is a deterministic policy agent.

**Built on December 3, 2026.** The market decision, quote endpoint and market-invoice screen are new. The transfer checker, Solana Pay QR and receipt screen come from the existing Busan devnet checkout.

## Run

Use Node 20+, run npm ci, copy .env.example to .env and fill MERCHANT_WALLET with your public devnet address. An optional COINGECKO_PRO_API_KEY selects the Pro endpoint; COINGECKO_DEMO_API_KEY authenticates the Demo endpoint. With both unset the server attempts public access. Run npm run build and npm start. Open http://localhost:3000/market-invoice and enter 1 USD or 0.01 SOL. The default maximum is 5 test USDC.

## How CoinGecko API is used

The server calls /api/v3/simple/price for solana and usd-coin with USD prices and last_updated_at. Missing, future and stale prices are held. A USDC price more than 0.5% away from $1 also stops issuance. USD-denominated invoices need a fresh USDC price; SOL-denominated invoices need both quotes. After rounding prices to six decimals, the agent rounds the final test USDC amount upward to a micro-unit. Prices are spot references. Neither a token exchange nor a price guarantee is provided.

## How Solana is used

The new endpoint delegates order creation to the existing Solana Pay service and requires Circle’s devnet USDC mint. The checkout encodes the merchant, token, exact amount and order reference. Only the chain verifier can issue a paid receipt. Creating an invoice never signs or transfers money.

## Demo

Open the market invoice screen, request 0.01 SOL, show the price timestamps, and open the test USDC checkout. To check the fail-closed path with a controlled feed, run npm test. Initial screens are in docs/long-tail. A current real quote requires access to CoinGecko. [Hackathon track](https://superteam.fun/earn/listing/long-tail-ai-agents-with-coingecko-data/).
