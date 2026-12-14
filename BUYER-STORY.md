# BUYER STORY — AI Text Utilities (x402-ai-text-utilities.ares-hms.workers.dev)

## WHAT THIS DOES
An agent needs to summarize, classify sentiment, clean grammar, or rewrite text mid-run without owning a model stack. It buys one of four routes: `/sentiment` (label, confidence, per-label scores), `/summarize` (plain-language summary), `/rewrite` (targeted rephrasing), `/grammar` (cleaned text). Input is up to 4K characters of text; output is structured JSON with model attribution and real per-call cost. A free `/preview` (10/IP/day) lets an agent sample quality before committing USDC.

## BEFORE / AFTER
| | Before (account-API world) | After (this lane) |
|---|---|---|
| Account | OpenAI/OpenRouter/GCP account + billing + API key provisioning | **None** — pay per call from a wallet |
| Commitment | $5–$20 pre-funded credits, or $400+/mo platform minimums (Serper-class contracts on search, Clearbit-class seats on enrichment) | **$1.00 per paid call, zero floor** |
| Integration | SDK install, key rotation, rate-limit plumbing, response schema glue | One x402 challenge → one USDC transfer → JSON. Verified live: settle tx `0xccd2027ea05cb312be57b6e3cdcda8729fa87b6696f96712d970f5e21ba0f428` returned `{"label":"neutral","confidence":0.85,"scores":{...},"model":"openai/gpt-4o-mini"}` |
| Unit price | gpt-4o-mini via OpenRouter ≈ $0.15/$0.60 per 1M in/out (agent adds its own serving) | $1.00 covers the bundle (4 routes + free preview); upstream cost ≈ $0.00004/call |

## PRICE DECISION (recorded)
$1.00 intentionally prices above the $0.01–$0.05 text-family comp median: it is the 4-route bundle entry with a free preview tier for quality gating. If 2nd-payer data shows conversion stalls at $1, the playbook price rule drops the entry routes — pricing changes are recorded in the ledger before any redeploy.
