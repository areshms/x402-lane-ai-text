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

Uses **HuggingFace free inference API** (no API key needed for public models):

- **Rewrite**: `microsoft/Phi-3.5-mini-instruct` — text generation
- **Sentiment**: `cardiffnlp/twitter-roberta-base-sentiment-latest` — sentiment classification
- **Summarize**: `facebook/bart-large-cnn` — abstractive summarization
- **Grammar**: `vennify/t5-base-grammar-correction` — grammar correction

This is the free data source constraint: zero upstream cost per call.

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
```

Optional KV namespace for preview rate limiting (`wrangler kv namespace create preview-kv`).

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
Agent → CF Worker (x402 gate) → HuggingFace Free Inference → Response
         │
         └─ USDC settle via CDP facilitator → Merchant wallet
```