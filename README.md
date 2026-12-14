# x402 AI Text Utilities Lane

Standalone Cloudflare Worker providing AI text utility endpoints sold at **$1/call** via the x402 protocol (USDC on Base, CDP facilitator).

## Endpoints

| Endpoint | Price | Description |
|----------|-------|-------------|
| `GET /rewrite?text=&tone=` | $1.00 | AI text rewrite/paraphrase (professional/casual/concise) |
| `GET /sentiment?text=` | $1.00 | AI sentiment analysis (positive/negative/neutral + scores) |
| `GET /summarize?text=` | $1.00 | AI text summarization (3-5 sentences) |
| `GET /grammar?text=` | $1.00 | AI grammar correction |
| `GET /preview?text=&mode=` | Free | Preview any utility (10 uses/IP/day) |
| `GET /health` | Free | Service health |
| `GET /v1/coverage` | Free | Service status |

## Backend

Uses **OpenRouter** (`openai/gpt-4o-mini`, ~$0.001–0.005 upstream per call):

- **Rewrite**: GPT-4o-mini with tone control (professional/casual/concise)
- **Sentiment**: GPT-4o-mini with structured JSON output (label, confidence, scores)
- **Summarize**: GPT-4o-mini, 3-5 sentence abstractive summarization
- **Grammar**: GPT-4o-mini grammar correction pass

OpenRouter key is set via wrangler secret. At $1/call, the margin on ~$0.003 upstream cost is 99.7%.

## x402 Payment Flow

1. Make an unpaid GET → HTTP 402 with `PAYMENT-REQUIRED` base64 header
2. Decode and sign the payment challenge (EIP-3009 permit2, USDC on Base)
3. Replay with `x-payment` header → HTTP 200 + `PAYMENT-RESPONSE` receipt

Merchant wallet: `0xc30B886C0dba8781263794b58Da45E5ea39eAFE5`

## Configuration (wrangler secrets)

```
npx wrangler secret put MERCHANT_ADDRESS     # 0xc30B886C0dba8781263794b58Da45E5ea39eAFE5
npx wrangler secret put CDP_API_KEY_ID       # from CDP portal
npx wrangler secret put CDP_API_KEY_SECRET   # from CDP portal
npx wrangler secret put OPENROUTER_API_KEY   # from openrouter.ai/keys
```

Optional KV namespace for preview rate limiting (`wrangler kv namespace create preview-kv`).

## Rate Limiting

Free preview endpoints are rate-limited via KV at **10 uses/IP/day**. Paid endpoints are limited via KV at **20 requests/minute/IP**. Both bindings use the same KV namespace.

**Limitations**: KV-backed rate limiting is approximate — under burst traffic, concurrent requests within the same second may all pass before the counter is written. For strict enforcement, deploy with a dedicated KV namespace per binding; the current shared namespace is adequate for typical usage patterns.

## Deploy

```bash
npx wrangler deploy
```

## Development

```bash
npx wrangler dev
curl http://localhost:8787/health
curl http://localhost:8787/preview?text=Hello+world&mode=sentiment
```

## x402 Bazaar Listing Draft

The worker serves:
- `/.well-known/x402` — standards-compliant manifest
- `/openapi.json` — OpenAPI 3.1 discovery document
- Each paid endpoint returns 402 with `extensions.bazaar` at the challenge's top level

After deploying with the CDP secrets set, make one self-buy settle on each route to trigger Bazaar indexing (see `scripts/` for buyer helpers).

## Architecture

```
Agent → CF Worker (x402 gate) → OpenRouter (gpt-4o-mini, ~$0.003/call) → Response
         │
         └─ USDC settle via CDP facilitator → Merchant wallet
```

## ToS & Honesty

- **OpenRouter**: Accessed under [OpenRouter's Terms of Service](https://openrouter.ai/terms). The worker sends text to OpenRouter's API for AI processing via an API key. OpenRouter may log requests per their privacy policy. Upstream cost is ~$0.001–0.005 per call; the $1.00 price includes this margin.
- **Model**: `openai/gpt-4o-mini` — operates under OpenAI's [Usage Policies](https://openai.com/policies/usage-policies) via OpenRouter's API. Users should not send PII or sensitive data.
- **Data flow**: Text submitted for processing is sent to OpenRouter's API endpoints. No data is stored by this worker beyond ephemeral request handling. The free preview endpoint (10 uses/IP/day) uses the same OpenRouter backend and is subject to the same data handling.