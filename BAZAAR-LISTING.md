# Bazaar Listing — HMS AI Text Utilities

## Origin URL
`https://x402-ai-text.ares-hms.workers.dev`

## Resources

| Resource | Price | Description |
|----------|-------|-------------|
| `GET /rewrite?text=&tone=` | $1.00 | AI text rewrite/paraphrase via free HuggingFace inference (microsoft/Phi-3.5-mini-instruct). Accepts text up to 4K chars, returns rewritten version preserving meaning with optional tone control (professional/casual/concise). |
| `GET /sentiment?text=` | $1.00 | AI sentiment analysis via free HuggingFace inference (cardiffnlp/twitter-roberta-base-sentiment-latest). Accepts text up to 4K chars, returns label (positive/negative/neutral) and confidence score. |
| `GET /summarize?text=` | $1.00 | AI text summarization via free HuggingFace inference (facebook/bart-large-cnn). Accepts text up to 8K chars, returns 3–5 sentence summary preserving key facts. |
| `GET /grammar?text=` | $1.00 | AI grammar correction via free HuggingFace inference (vennify/t5-base-grammar-correction). Accepts text up to 4K chars, returns grammatically corrected version. |

## x402 Protocol

- **Version**: x402 v2
- **Scheme**: exact
- **Network**: eip155:8453 (Base mainnet)
- **Asset**: USDC (0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913)
- **Facilitator**: Coinbase CDP (api.cdp.coinbase.com/platform/v2/x402)
- **Merchant**: 0xc30B886C0dba8781263794b58Da45E5ea39eAFE5

## Discovery Documents

- `/.well-known/x402` — standards-compliant manifest
- `/openapi.json` — OpenAPI 3.1 discovery document
- `/health` — free health check

## Free Endpoints

- `GET /health` — service health + resource list
- `GET /v1/coverage` — real record counts per endpoint
- `GET /preview?text=&mode=` — preview any utility (10 uses/IP/day)
- `GET /openapi.json` — discovery document
- `GET /.well-known/x402` — x402 manifest

## Tags

ai-text, rewrite, sentiment, summarize, grammar, nlp, text-processing, huggingface, agent-payments

## Service Name

HMS AI Text Utilities

## MCP Wrapper

After deployment, regenerate the hms-mcp wrapper tools to include these new tools:
- `ai_text_rewrite`
- `ai_text_sentiment`
- `ai_text_summarize`
- `ai_text_grammar`

## Indexing Notes

Bazaar indexes on first settled call per route. Deploy with CDP secrets set, then run one index-settle per route (self-buy ~$4 total, approved merchant wallet spend). Routes are ALWAYS live (no data gate — upstream API per call).

## Registry Checklists

- [ ] Coinbase Bazaar: auto-indexes on first settle
- [ ] x402scan: register origin via `POST /api/x402/registry/register-origin`
- [ ] mcp.so: $39 one-time listing (separate submission)
- [ ] Glama.ai: free listing via GitHub MCP-server repo