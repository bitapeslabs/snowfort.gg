# Vendor — subfrost-connect demo app

External dapp that connects to a SUBFROST wallet through the
[`subfrost-connect`](../subfrost-connect) SDK. It shows the connected
account's BTC + alkane balances and lets you transfer BTC or alkane tokens:
the app builds an **unsigned PSBT** locally (same SDKs as the subfrost app),
asks SUBFROST to sign it via popup, then finalizes and broadcasts.

## Run locally

```bash
# 1. Start the subfrost app (default: http://localhost:3000)
cd ../subfrost-app && pnpm install && pnpm dev

# 2. Start the vendor app on port 3001
pnpm install
pnpm dev   # http://localhost:3001
```

In the vendor app:

1. Set the **SUBFROST app origin** (default `http://localhost:3000`).
2. Click **Connect wallet** → the SUBFROST `/request/wallets` popup opens →
   unlock your keystore → pick an account.
3. Balances load for the connected address (BTC via `esplora_address::utxo`,
   alkanes via the canonical dust-UTXO → `alkanes_protorunesbyoutpoint`
   fan-out — the same recipes the subfrost app uses).
4. Use **Transfer** to send BTC or an alkane. The unsigned PSBT is built here
   (BTC: bitcoinjs-lib + `computeSendFee`; alkanes: the WASM SDK's
   `alkanesExecuteWithStrings` with `auto_confirm: false`), signed in the
   SUBFROST `/request/sign` popup (transaction overview + Sign button), then
   finalized + broadcast by this app. Closing the popup cancels the transfer.

## Notes

- Networks: mainnet / testnet / signet / regtest / subfrost-regtest /
  regtest-local / oylnet. The network is adopted from the SUBFROST connect
  response. `devnet` is **not** supported — it runs in-browser behind a fetch
  interceptor inside the subfrost tab and isn't reachable from another origin.
- `lib/alkanes-web-sys/` is a copy of `subfrost-app/lib/oyl/alkanes/` (the
  vendored `@alkanes/ts-sdk` WASM). When subfrost-app updates its copy, re-copy:
  `cp ../subfrost-app/lib/oyl/alkanes/alkanes_web_sys* lib/alkanes-web-sys/`
- All browser RPC goes through `/api/rpc/<network>` (CORS proxy adapted from
  the subfrost app's).
- BTC coin-selection never spends UTXOs ≤ 1000 sats — alkane tokens live on
  dust UTXOs and spending one destroys them.
