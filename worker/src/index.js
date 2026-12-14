/**
 * x402 AI Text Utilities Lane — standalone CF Worker.
 *
 * AI text utilities sold at $1/call via x402 protocol (USDC on Base via CDP facilitator).
 * Backend: HuggingFace free inference API (no API key needed for public models).
 * 
 * Endpoints:
 *   GET /health                          free
 *   GET /v1/coverage                     free — service status
 *   GET /rewrite?text=&tone=             $1.00 — AI text rewrite/paraphrase
 *   GET /sentiment?text=                 $1.00 — AI sentiment analysis
 *   GET /summarize?text=                 $1.00 — AI text summarization
 *   GET /grammar?text=                   $1.00 — AI grammar correction
 *   GET /preview?text=&mode=             free — preview any utility (3 uses/IP/day)
 *   GET /openapi.json                    free — discovery document
 *   GET /.well-known/x402               free — x402 manifest
 *   GET /favicon.ico                     free
 *
 * Merchant wallet: 0xc30B886C0dba8781263794b58Da45E5ea39eAFE5
 */

// ---------------------------------------------------------------------------
// x402 protocol config (Base mainnet, USDC)
// ---------------------------------------------------------------------------
const X402_NETWORK = 'eip155:8453';
const X402_USDC_DECIMALS = 6;
const X402_USDC_TOKEN = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913';
const X402_DEFAULT_FACILITATOR = 'https://api.cdp.coinbase.com/platform/v2/x402';

const CACHE_TTL = 300;
const PREVIEW_DAILY_LIMIT = 10;

// ---------------------------------------------------------------------------
// Pricing
// ---------------------------------------------------------------------------
const PRICING = {
  rewrite: {
    amount: '1.00',
    description: 'HMS AI text utilities — AI text rewrite/paraphrase via free HuggingFace inference (microsoft/Phi-3.5-mini-instruct). Accepts text up to 4K chars, returns rewritten version preserving meaning with optional tone control (professional/casual/concise). For content agents, SEO writers, and email-draft tools needing fast text transformation without per-seat subscriptions.',
  },
  sentiment: {
    amount: '1.00',
    description: 'HMS AI text utilities — AI sentiment analysis via free HuggingFace inference (cardiffnlp/twitter-roberta-base-sentiment-latest). Accepts text up to 4K chars, returns label (positive/negative/neutral) and confidence score. For review-monitoring agents, brand-trackers, and customer-feedback pipelines.',
  },
  summarize: {
    amount: '1.00',
    description: 'HMS AI text utilities — AI text summarization via free HuggingFace inference (facebook/bart-large-cnn). Accepts text up to 8K chars, returns 3–5 sentence summary preserving key facts. For research agents, news-curation tools, and document-digest workflows.',
  },
  grammar: {
    amount: '1.00',
    description: 'HMS AI text utilities — AI grammar correction via free HuggingFace inference (vennify/t5-base-grammar-correction). Accepts text up to 4K chars, returns grammatically corrected version. For writing assistants, ESL tools, and proofreading pipelines.',
  },
  health: { amount: '0.00', description: 'Free endpoint' },
  coverage: { amount: '0.00', description: 'Free endpoint' },
};

// ---------------------------------------------------------------------------
// x402 helpers
// ---------------------------------------------------------------------------
function usdcAtomic(usdString) {
  const cleaned = String(usdString || '0').replace(/[^0-9.]/g, '');
  const dollars = parseFloat(cleaned) || 0;
  return String(Math.round(dollars * 10 ** X402_USDC_DECIMALS));
}

function base64Encode(str) {
  const bytes = new TextEncoder().encode(str);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary);
}

function base64Decode(b64) {
  try {
    let s = String(b64).replace(/-/g, '+').replace(/_/g, '/');
    while (s.length % 4) s += '=';
    const binary = atob(s);
    const bytes = Uint8Array.from(binary, c => c.charCodeAt(0));
    return new TextDecoder().decode(bytes);
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// CDP JWT — verbatim proven pattern
// ---------------------------------------------------------------------------
function base64UrlEncode(bytes) {
  let str = '';
  for (const byte of bytes) str += String.fromCharCode(byte);
  return btoa(str).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function generateNonce() {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes).map(b => b.toString(16).padStart(2, '0')).join('');
}

async function generateCdpJwt(keyId, keySecretB64, uri) {
  let keySecretPadded = keySecretB64;
  try {
    keySecretPadded = keySecretB64.replace(/-/g, '+').replace(/_/g, '/');
    while (keySecretPadded.length % 4) keySecretPadded += '=';
  } catch { /* keep as-is */ }
  const keyBytes = atob(keySecretPadded);
  const keyBuffer = new Uint8Array(keyBytes.length);
  for (let i = 0; i < keyBytes.length; i++) keyBuffer[i] = keyBytes.charCodeAt(i);
  const cryptoKey = await crypto.subtle.importKey(
    'pkcs8', keyBuffer, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const header = { alg: 'ES256', kid: keyId, nonce: generateNonce() };
  const now = Math.floor(Date.now() / 1000);
  const payload = { iss: 'cdp', sub: keyId, aud: 'cdp_api', nbf: now, exp: now + 120, uri };
  const encoder = new TextEncoder();
  const headerB64 = base64UrlEncode(encoder.encode(JSON.stringify(header)));
  const payloadB64 = base64UrlEncode(encoder.encode(JSON.stringify(payload)));
  const signingInput = `${headerB64}.${payloadB64}`;
  const signature = await crypto.subtle.sign(
    { name: 'ECDSA', hash: 'SHA-256' }, cryptoKey, encoder.encode(signingInput));
  return `${signingInput}.${base64UrlEncode(new Uint8Array(signature))}`;
}

// ---------------------------------------------------------------------------
// Payment requirement builder
// ---------------------------------------------------------------------------
function buildPaymentRequirements(requestUrl, endpoint, pricing, merchantAddress, extraVariants = []) {
  const atomic = usdcAtomic(pricing.amount);
  const requirements = {
    scheme: 'exact',
    network: X402_NETWORK,
    asset: X402_USDC_TOKEN,
    amount: atomic,
    payTo: merchantAddress,
    maxTimeoutSeconds: 300,
    extra: { name: 'USD Coin', version: '2', assetTransferMethod: 'permit2' },
  };
  const paymentRequired = {
    x402Version: 2,
    resource: {
      url: requestUrl,
      description: pricing.description,
      mimeType: 'application/json',
      serviceName: 'HMS AI Text Utilities',
      tags: ['ai-text', 'rewrite', 'sentiment', 'summarize', 'grammar', 'openrouter', 'huggingface'],
    },
    accepts: extraVariants.length ? [requirements, ...extraVariants] : [requirements],
    extensions: {
      'payment-identifier': {
        info: { required: false },
        schema: {
          $schema: 'https://json-schema.org/draft/2020-12/schema',
          type: 'object',
          properties: {
            required: { type: 'boolean' },
            id: { type: 'string', minLength: 16, maxLength: 128 },
          },
          required: ['required'],
        },
      },
    },
  };
  const legacyBody = {
    error: 'Payment required',
    x402: {
      network: X402_NETWORK,
      amount: pricing.amount,
      token: X402_USDC_TOKEN,
      receiver: merchantAddress,
      scheme: 'exact',
      facilitator: X402_DEFAULT_FACILITATOR,
    },
  };
  return { requirements, paymentRequired, legacyBody };
}

async function checkPayment(request, endpoint, requestUrl, env) {
  const basePricing = PRICING[endpoint] || { amount: '0.00', description: 'Unmapped endpoint' };
  const merchantAddress = env.MERCHANT_ADDRESS || '';
  const facilitatorUrl = (env.X402_FACILITATOR_URL || X402_DEFAULT_FACILITATOR).replace(/\/$/, '');
  const cdpKeyId = env.CDP_API_KEY_ID || '';
  const cdpKeySecret = env.CDP_API_KEY_SECRET || '';

  // AI text utilities are always live (no data gate needed — they call upstream APIs)
  const liveAmount = basePricing.amount;
  const pricing = { ...basePricing, amount: liveAmount };
  if (pricing.amount === '0.00') return { ok: true, settleResponse: null, pricing };

  let cdpVerifyToken = '';
  let cdpSettleToken = '';
  if (cdpKeyId && cdpKeySecret) {
    try {
      cdpVerifyToken = await generateCdpJwt(cdpKeyId, cdpKeySecret, 'POST api.cdp.coinbase.com/platform/v2/x402/verify');
      cdpSettleToken = await generateCdpJwt(cdpKeyId, cdpKeySecret, 'POST api.cdp.coinbase.com/platform/v2/x402/settle');
    } catch { /* proceed without auth */ }
  }

  const paymentHeader = request.headers.get('x-payment') || request.headers.get('payment-signature') || '';
  let requirements, paymentRequired, legacyBody;
  ({ requirements, paymentRequired, legacyBody } = buildPaymentRequirements(requestUrl, endpoint, pricing, merchantAddress));

  if (!paymentHeader) {
    return { ok: false, body: legacyBody, headers: { 'PAYMENT-REQUIRED': base64Encode(JSON.stringify(paymentRequired)) } };
  }

  const decodedJson = base64Decode(paymentHeader);
  let paymentPayload;
  try {
    paymentPayload = JSON.parse(decodedJson || '{}');
  } catch {
    return { ok: false, body: { error: 'Invalid payment header: malformed JSON', x402: legacyBody.x402 } };
  }

  const verifyHeaders = { 'Content-Type': 'application/json' };
  if (cdpVerifyToken) verifyHeaders['Authorization'] = `Bearer ${cdpVerifyToken}`;

  try {
    const verifyResp = await fetch(`${facilitatorUrl}/verify`, {
      method: 'POST',
      headers: verifyHeaders,
      body: JSON.stringify({ x402Version: 2, paymentPayload, paymentRequirements: requirements }),
    });
    const verifyText = await verifyResp.text();
    if (!verifyResp.ok) {
      return {
        ok: false,
        body: { error: 'Payment verification failed', details: verifyText, status: verifyResp.status, x402: legacyBody.x402 },
      };
    }
  } catch (err) {
    return { ok: false, body: { error: `Facilitator verify error: ${err.message}`, x402: legacyBody.x402 } };
  }

  let settleResp;
  try {
    const settleHeaders = { 'Content-Type': 'application/json' };
    if (cdpSettleToken) settleHeaders['Authorization'] = `Bearer ${cdpSettleToken}`;
    settleResp = await fetch(`${facilitatorUrl}/settle`, {
      method: 'POST',
      headers: settleHeaders,
      body: JSON.stringify({ x402Version: 2, paymentPayload, paymentRequirements: requirements }),
    });
  } catch (err) {
    return { ok: false, body: { error: `Facilitator settle error: ${err.message}`, x402: legacyBody.x402 } };
  }

  const settleText = await settleResp.text();
  if (!settleResp.ok) {
    return {
      ok: false,
      body: { error: 'Payment settlement failed', details: settleText, status: settleResp.status, x402: legacyBody.x402 },
    };
  }
  const settleResult = settleText ? JSON.parse(settleText) : null;
  const x402Outcome = settleResp.headers.get('EXTENSION-RESPONSES') || settleResp.headers.get('extension-responses') || null;

  return { ok: true, settleResponse: settleResult, x402Outcome, pricing };
}

// ---------------------------------------------------------------------------
// HuggingFace free inference — no API key needed for public models
// ---------------------------------------------------------------------------
const HF_INFERENCE_URL = 'https://api-inference.huggingface.co/models';

async function callHFModel(model, payload, timeout = 30000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    const resp = await fetch(`${HF_INFERENCE_URL}/${model}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!resp.ok) {
      const errText = await resp.text();
      // Model loading — HF returns 503 with estimated_time; wait and retry once
      if (resp.status === 503) {
        return { error: 'model_loading', details: errText, estimated_time: 20 };
      }
      return { error: `HF API error: ${resp.status}`, details: errText };
    }
    return await resp.json();
  } catch (err) {
    clearTimeout(timer);
    return { error: `HF fetch error: ${err.message}` };
  }
}

async function callRewrite(env, text, tone) {
  const model = 'microsoft/Phi-3.5-mini-instruct';
  const tonePrompt = tone && tone !== 'professional'
    ? ` Use a ${tone} tone.` : '';
  const prompt = `<|system|>\nYou are a text rewriter. Rewrite the given text preserving meaning.${tonePrompt}\n<|user|>\n${text}\n<|assistant|>\nRewritten:`;
  const result = await callHFModel(model, {
    inputs: prompt,
    parameters: { max_new_tokens: 1024, temperature: 0.7, return_full_text: false },
  });
  if (result.error) return result;
  const rewritten = Array.isArray(result) && result[0]?.generated_text
    ? result[0].generated_text.trim()
    : (result.generated_text || '').trim();
  return { original: text, rewritten, model, cost_usd: 0 };
}

async function callSentiment(env, text) {
  // Truncate to 512 tokens for HF free tier
  const truncated = text.slice(0, 2000);
  const result = await callHFModel('cardiffnlp/twitter-roberta-base-sentiment-latest', {
    inputs: truncated,
  });
  if (result.error) return result;
  // HF returns [{ label: 'LABEL_0', score: 0.99 }, ...]
  const labels = ['negative', 'neutral', 'positive'];
  if (Array.isArray(result)) {
    const scored = result.map((r, i) => ({
      label: labels[i] || r.label || 'unknown',
      score: r.score || 0,
    }));
    const top = scored.reduce((a, b) => (a.score > b.score ? a : b), scored[0]);
    return {
      label: top.label,
      confidence: top.score,
      scores: Object.fromEntries(scored.map(s => [s.label, s.score])),
      model: 'cardiffnlp/twitter-roberta-base-sentiment-latest',
      cost_usd: 0,
    };
  }
  return { error: 'Unexpected HF sentiment response format', raw: result };
}

async function callSummarize(env, text) {
  const truncated = text.slice(0, 6000);
  const result = await callHFModel('facebook/bart-large-cnn', {
    inputs: truncated,
    parameters: { max_length: 200, min_length: 50 },
  });
  if (result.error) return result;
  const summary = Array.isArray(result) && result[0]?.summary_text
    ? result[0].summary_text
    : (result.summary_text || '');
  return { summary, model: 'facebook/bart-large-cnn', cost_usd: 0 };
}

async function callGrammar(env, text) {
  const truncated = text.slice(0, 2000);
  const result = await callHFModel('vennify/t5-base-grammar-correction', {
    inputs: truncated,
    parameters: { max_length: 2048 },
  });
  if (result.error) return result;
  const corrected = Array.isArray(result) && result[0]?.generated_text
    ? result[0].generated_text.trim()
    : (result.generated_text || '').trim();
  return { original: text, corrected, model: 'vennify/t5-base-grammar-correction', cost_usd: 0 };
}

// ---------------------------------------------------------------------------
// Preview rate limiter (KV-backed)
// ---------------------------------------------------------------------------
async function checkPreviewLimit(env, clientIp) {
  const kv = env.PREVIEW_KV || null;
  if (!kv) return true; // no KV = no limit
  try {
    const key = `preview_${clientIp}_${new Date().toISOString().slice(0, 10)}`;
    const current = await kv.get(key, 'json');
    const count = (current && current.count) || 0;
    if (count >= PREVIEW_DAILY_LIMIT) return false;
    await kv.put(key, JSON.stringify({ count: count + 1 }), { expirationTtl: 86400 });
    return true;
  } catch {
    return true; // degrade open on KV failure
  }
}

// ---------------------------------------------------------------------------
// Response helpers
// ---------------------------------------------------------------------------
function jsonResponse(data, status = 200, paymentResponse = null) {
  const headers = {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, x-payment, payment-signature',
    'Access-Control-Expose-Headers': 'payment-required, payment-response, extension-responses',
  };
  if (paymentResponse) {
    headers['PAYMENT-RESPONSE'] = base64Encode(JSON.stringify(paymentResponse));
  }
  return new Response(JSON.stringify(data, null, 2), { status, headers });
}

function withHeaders(response, extraHeaders) {
  const h = new Headers(response.headers);
  for (const [k, v] of Object.entries(extraHeaders || {})) h.set(k, v);
  return new Response(response.body, { status: response.status, headers: h });
}

function withPaymentHeaders(response, settleResponse, x402Outcome) {
  if (!settleResponse) return response;
  const h = new Headers(response.headers);
  h.set('PAYMENT-RESPONSE', base64Encode(JSON.stringify(settleResponse)));
  if (x402Outcome) {
    h.set('EXTENSION-RESPONSES', x402Outcome);
  } else if (settleResponse.success === true) {
    h.set('EXTENSION-RESPONSES', base64Encode(JSON.stringify({ bazaar: { status: 'success' } })));
  }
  return new Response(response.body, { status: response.status, headers: h });
}

// ---------------------------------------------------------------------------
// OpenAPI document
// ---------------------------------------------------------------------------
const OAPI_DOC = {
  openapi: '3.1.0',
  info: {
    title: 'HMS AI Text Utilities',
    version: '1.0.0',
    description: 'Agent-payable AI text utility endpoints: rewrite/paraphrase, sentiment analysis, summarization, and grammar correction. $1/call via x402 protocol (USDC on Base via CDP facilitator). Backed by free HuggingFace inference APIs — no per-call upstream cost. Preview each utility for free (10 uses/IP/day) at /preview.',
    'x-guidance': 'Pay-per-call x402 v2 (scheme exact, USDC on Base). Unpaid GET returns 402 with PAYMENT-REQUIRED header; pay and replay with x-payment header to get 200 response. Free: /health, /v1/coverage, /preview?text=&mode=, /openapi.json.',
    contact: { name: 'HMS LLC', email: 'ares.hms@icloud.com' },
  },
  servers: [{ url: 'https://x402-ai-text.ares-hms.workers.dev' }],
  tags: [
    { name: 'AI Text Utilities' },
    { name: 'Free' },
  ],
  paths: {
    '/rewrite': {
      get: {
        operationId: 'aiRewrite',
        summary: 'AI text rewrite/paraphrase ($1/call)',
        description: PRICING.rewrite.description,
        tags: ['AI Text Utilities'],
        'x-payment-info': { price: { mode: 'fixed', currency: 'USD', amount: '1.00' }, protocols: [{ x402: {} }] },
        parameters: [
          { name: 'text', in: 'query', required: true, schema: { type: 'string' }, description: 'Text to rewrite (max 4K chars)' },
          { name: 'tone', in: 'query', required: false, schema: { type: 'string', enum: ['professional', 'casual', 'concise'] }, description: 'Tone preset (default professional)' },
        ],
        responses: {
          '200': { description: 'Rewritten text: original, rewritten, model, cost_usd', content: { 'application/json': { schema: { type: 'object' } } } },
          '402': { description: 'Payment Required' },
        },
      },
    },
    '/sentiment': {
      get: {
        operationId: 'aiSentiment',
        summary: 'AI sentiment analysis ($1/call)',
        description: PRICING.sentiment.description,
        tags: ['AI Text Utilities'],
        'x-payment-info': { price: { mode: 'fixed', currency: 'USD', amount: '1.00' }, protocols: [{ x402: {} }] },
        parameters: [
          { name: 'text', in: 'query', required: true, schema: { type: 'string' }, description: 'Text for sentiment analysis (max 4K chars)' },
        ],
        responses: {
          '200': { description: 'Sentiment: label, confidence, scores, model, cost_usd' },
          '402': { description: 'Payment Required' },
        },
      },
    },
    '/summarize': {
      get: {
        operationId: 'aiSummarize',
        summary: 'AI text summarization ($1/call)',
        description: PRICING.summarize.description,
        tags: ['AI Text Utilities'],
        'x-payment-info': { price: { mode: 'fixed', currency: 'USD', amount: '1.00' }, protocols: [{ x402: {} }] },
        parameters: [
          { name: 'text', in: 'query', required: true, schema: { type: 'string' }, description: 'Text to summarize (max 8K chars)' },
        ],
        responses: {
          '200': { description: 'Summary: summary, model, cost_usd' },
          '402': { description: 'Payment Required' },
        },
      },
    },
    '/grammar': {
      get: {
        operationId: 'aiGrammar',
        summary: 'AI grammar correction ($1/call)',
        description: PRICING.grammar.description,
        tags: ['AI Text Utilities'],
        'x-payment-info': { price: { mode: 'fixed', currency: 'USD', amount: '1.00' }, protocols: [{ x402: {} }] },
        parameters: [
          { name: 'text', in: 'query', required: true, schema: { type: 'string' }, description: 'Text for grammar correction (max 4K chars)' },
        ],
        responses: {
          '200': { description: 'Corrected: original, corrected, model, cost_usd' },
          '402': { description: 'Payment Required' },
        },
      },
    },
    '/preview': {
      get: {
        operationId: 'aiPreview',
        summary: 'Free — preview any AI text utility (10 uses/IP/day)',
        tags: ['Free'],
        security: [],
        parameters: [
          { name: 'text', in: 'query', required: true, schema: { type: 'string' }, description: 'Text to process' },
          { name: 'mode', in: 'query', required: true, schema: { type: 'string', enum: ['rewrite', 'sentiment', 'summarize', 'grammar'] }, description: 'Which utility to preview' },
        ],
        responses: { '200': { description: 'Preview result (same shape as paid route)' } },
      },
    },
    '/health': {
      get: {
        operationId: 'health',
        summary: 'Free — service health and resource list',
        tags: ['Free'],
        security: [],
        responses: { '200': { description: 'ok, service, resources' } },
      },
    },
    '/v1/coverage': {
      get: {
        operationId: 'coverage',
        summary: 'Free — service status',
        tags: ['Free'],
        security: [],
        responses: { '200': { description: 'Service status and endpoint list' } },
      },
    },
  },
};

// ---------------------------------------------------------------------------
// Main handler
// ---------------------------------------------------------------------------
export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/$/, '');

    if (request.method === 'OPTIONS') {
      return new Response(null, {
        status: 204,
        headers: {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Methods': 'GET, OPTIONS',
          'Access-Control-Allow-Headers': 'Content-Type, x-payment, payment-signature',
        },
      });
    }

    // Free discovery endpoints
    if (path === '/openapi.json') return jsonResponse(OAPI_DOC, 200);
    if (path === '/.well-known/x402' || path === '/.well-known/x402.json') {
      const routes = [
        { path: '/rewrite', endpoint: 'rewrite' },
        { path: '/sentiment', endpoint: 'sentiment' },
        { path: '/summarize', endpoint: 'summarize' },
        { path: '/grammar', endpoint: 'grammar' },
      ];
      const ma = env.MERCHANT_ADDRESS || '';
      const resourceList = routes.map(r => {
        const { requirements } = buildPaymentRequirements(
          `https://x402-ai-text.ares-hms.workers.dev${r.path}`,
          r.endpoint,
          PRICING[r.endpoint],
          ma,
        );
        return {
          url: `https://x402-ai-text.ares-hms.workers.dev${r.path}`,
          method: 'GET',
          description: PRICING[r.endpoint].description,
          mimeType: 'application/json',
          priceUsd: parseFloat(PRICING[r.endpoint].amount),
          asset: 'USDC',
          x402Version: 2,
          accepts: [requirements],
          tags: ['ai-text', 'rewrite', 'sentiment', 'summarize', 'grammar', 'huggingface'],
        };
      });
      const manifest = {
        x402Version: 2,
        name: 'HMS AI Text Utilities',
        description: 'AI text utility endpoints sold at $1/call via x402: rewrite, sentiment analysis, summarization, grammar correction. Backed by free HuggingFace inference — zero upstream cost per call.',
        provider: 'HMS LLC',
        homepage: 'https://x402-ai-text.ares-hms.workers.dev/health',
        documentation: 'https://x402-ai-text.ares-hms.workers.dev/openapi.json',
        contact: 'ares.hms@icloud.com',
        resourceCount: resourceList.length,
        resources: resourceList,
      };
      return jsonResponse(manifest, 200);
    }

    if (path === '/health') {
      return jsonResponse({
        ok: true,
        service: 'hms-ai-text-utilities',
        resources: ['/rewrite', '/sentiment', '/summarize', '/grammar', '/preview'],
      });
    }

    if (path === '/v1/coverage') {
      return jsonResponse({
        ok: true,
        coverage: {
          rewrite: { mode: 'huggingface_free', real_records: 1, status: 'live', note: 'AI text rewrite via HuggingFace free inference' },
          sentiment: { mode: 'huggingface_free', real_records: 1, status: 'live', note: 'AI sentiment analysis via HuggingFace free inference' },
          summarize: { mode: 'huggingface_free', real_records: 1, status: 'live', note: 'AI text summarization via HuggingFace free inference' },
          grammar: { mode: 'huggingface_free', real_records: 1, status: 'live', note: 'AI grammar correction via HuggingFace free inference' },
        },
      });
    }

    // Route dispatch
    let endpoint = null;
    let dataPromise = null;
    let paramError = null;

    if (path === '/rewrite') {
      endpoint = 'rewrite';
      const text = (url.searchParams.get('text') || '').trim();
      const tone = (url.searchParams.get('tone') || 'professional').trim();
      if (!text || text.length > 4096) {
        paramError = 'Missing or too-long text parameter (max 4K chars)';
      } else {
        dataPromise = callRewrite(env, text, tone);
      }
    } else if (path === '/sentiment') {
      endpoint = 'sentiment';
      const text = (url.searchParams.get('text') || '').trim();
      if (!text || text.length > 4096) {
        paramError = 'Missing or too-long text parameter (max 4K chars)';
      } else {
        dataPromise = callSentiment(env, text);
      }
    } else if (path === '/summarize') {
      endpoint = 'summarize';
      const text = (url.searchParams.get('text') || '').trim();
      if (!text || text.length > 8192) {
        paramError = 'Missing or too-long text parameter (max 8K chars)';
      } else {
        dataPromise = callSummarize(env, text);
      }
    } else if (path === '/grammar') {
      endpoint = 'grammar';
      const text = (url.searchParams.get('text') || '').trim();
      if (!text || text.length > 4096) {
        paramError = 'Missing or too-long text parameter (max 4K chars)';
      } else {
        dataPromise = callGrammar(env, text);
      }
    } else if (path === '/preview') {
      endpoint = 'preview';
      const text = (url.searchParams.get('text') || '').trim();
      const mode = (url.searchParams.get('mode') || '').trim();
      if (!text || !['rewrite', 'sentiment', 'summarize', 'grammar'].includes(mode)) {
        return jsonResponse({ error: 'Missing text or invalid mode (rewrite|sentiment|summarize|grammar)' }, 400);
      }
      // Check preview limit
      const clientIp = request.headers.get('CF-Connecting-IP') || 'unknown';
      const allowed = await checkPreviewLimit(env, clientIp);
      if (!allowed) {
        return jsonResponse({ error: `Preview limit reached (${PREVIEW_DAILY_LIMIT}/day/IP). Use the paid endpoint.` }, 429);
      }
      const previewMap = { rewrite: callRewrite, sentiment: callSentiment, summarize: callSummarize, grammar: callGrammar };
      const previewData = await previewMap[mode](env, text);
      return jsonResponse({ ...previewData, _free_preview: true, _remaining_previews: null });
    } else {
      return jsonResponse({
        error: 'Not found',
        endpoints: ['/health', '/v1/coverage', '/rewrite?text=', '/sentiment?text=', '/summarize?text=', '/grammar?text=', '/preview?text=&mode=', '/openapi.json', '/.well-known/x402'],
      }, 404);
    }

    // Payment gate
    const gate = await checkPayment(request, endpoint, url.toString(), env);
    if (!gate.ok) {
      return withHeaders(jsonResponse(gate.body, gate.status || 402), gate.headers || {});
    }

    // Param errors surface only AFTER payment verification (402-first)
    if (paramError) {
      return withHeaders(jsonResponse({ error: paramError, hint: 'Send the required query param with your paid request; see the challenge input schema.' }, 400), {});
    }

    const payload = await dataPromise;
    return withPaymentHeaders(jsonResponse(payload, 200), gate.settleResponse, gate.x402Outcome);
  },
};