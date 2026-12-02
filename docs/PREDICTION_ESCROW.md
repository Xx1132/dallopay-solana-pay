# Binary prediction market · devnet USDC

Two distinct buyers fund equal YES and NO orders into one dedicated SPL Token 2-of-2 multisig. The local DalloPay order service verifies their deposits. After the market closes, the designated resolver chooses the outcome and an independent operator reviews it. Both keys must sign the token payout to the winning depositor. Outcome correctness and liveness depend on these two people. The escrow is manually resolved, with no automatic oracle or unilateral refund. The module prepares one unsigned instruction. It has no signing key or broadcast function.

### Reproduce the settlement without funds

Use Node 22+ and Linux, macOS or WSL2 for the optional local Solana VM. In the project root run:

```shell
npm ci
npm run build
npm test
npm ci --prefix simulation/prediction
npm --prefix simulation/prediction test
```

The simulation provides a pre-funded local 0.20 USDC test vault and two fixture deposit receipts. It executes the SPL Token program twice: one signer fails and leaves the funds in the vault, then two signatures move the full 0.20 USDC to the winning deposit wallet. The verifier's unit tests separately check distinct deposits, chain, amount, mint, cutoff, winner selection and signer roles.

### Prepare an unsigned instruction against devnet

1. Set MERCHANT_WALLET to a dedicated SPL Token multisig created for this market (2 of 2; independent operator and resolver). Start the existing DalloPay devnet server on 127.0.0.1:3000. Use a fresh multisig for each market and keep a record of its terms before accepting stakes.
2. Create two equal orders from the existing checkout, assign one order ID to YES and one to NO, and publish the cutoff, outcome resolution rule and assigned IDs. Each participant pays their side before the cutoff. Both deposits must originate from different wallets. Provision the winner's associated token account. This demonstration supports two funded sides only. A missing second side or disputed outcome needs a jointly authorized return outside this module.
3. Create a local market.json with fields as illustrated below. Replace angle-bracket entries with actual keys and DalloPay order IDs. Use base units (100000 = 0.10 devnet USDC).
4. After cutoff, run `npm run market:plan -- market.json YES` or choose NO. The CLI queries the canonical devnet RPC, checks the multisig program and exact membership, asks the existing checkout to verify both deposits, checks the pot and target account, and prints the unsigned instruction with its account metas. Account authorities must independently confirm settings and outcome.

```json
{"marketId":"shipping-001","closesAt":"2026-12-05T18:00:00Z","stakeBaseUnits":"100000",
 "multisig":"<dedicated SPL multisig>","operator":"<operator public key>","resolver":"<resolver public key>",
 "orders":{"YES":"<YES order id>","NO":"<NO order id>"}}
```

The local simulation proves the SPL Token payout behavior. A real matched devnet market transaction and the short contest demo are pending. No pm-AMM integration is claimed.
