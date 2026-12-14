// Shared plumbing for the live data tools: base URLs, envelope-aware fetchers,
// the read-only tool factory (`ro`), argument helpers ported from the dashboard's
// WebMCP catalogue, symbol resolution, error enrichment, and the TTL cache.
// Every endpoint is keyless and read-only; all responses use the Orderly
// envelope `{ success, data, ... }` which is unwrapped here.

// ── base URLs (env-overridable for tests/dev) ─────────────────────────────────

function envUrl(name: string, fallback: string): string {
  const value = process.env[name];
  return value && value.trim() !== '' ? value.trim().replace(/\/+$/, '') : fallback;
}

export const EVM_API_URL = envUrl('ORDERLY_EVM_API_URL', 'https://api-evm.orderly.network');
export const QUERY_SERVICE_URL = envUrl(
  'ORDERLY_QUERY_SERVICE_URL',
  'https://orderly-dashboard-query-service.orderly.network'
);
export const DATA_API_URL = envUrl('ORDERLY_DATA_API_URL', 'https://data-api.orderly.network');

const FETCH_TIMEOUT_MS = 20_000;

// ── tool definition shapes ────────────────────────────────────────────────────

export interface LiveToolResult {
  content: Array<{ type: 'text'; text: string }>;
  isError?: boolean;
}

export interface LiveToolInputSchema {
  type: 'object';
  properties?: Record<string, unknown>;
  required?: string[];
  [key: string]: unknown;
}

export interface LiveToolDefinition {
  name: string;
  title: string;
  description: string;
  inputSchema: LiveToolInputSchema;
  execute: (args: Record<string, unknown>) => Promise<LiveToolResult>;
}

// ── argument helpers (ported from the dashboard WebMCP helpers) ───────────────

export function asString(v: unknown): string | undefined {
  return typeof v === 'string' && v !== '' ? v : undefined;
}

export function clampInt(v: unknown, min: number, max: number, fallback: number): number {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? parseInt(v, 10) : NaN;
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(n)));
}

// Supported candle intervals for get_market_detail. Exposed as a JSON-Schema enum
// so agents can't pass an interval the API would reject. Default is '1h'.
export const CANDLE_INTERVALS = ['5m', '15m', '1h', '4h', '1d'] as const;

// Normalise a perp symbol argument. Bare base ticks ("BTC") are wrapped into the
// canonical USDC perp ("PERP_BTC_USDC"); already-full symbols — including
// broker-suffixed ones such as "PERP_AAPL_USDC_mythos" — pass through unchanged
// so their casing is preserved.
export function normalizeSymbol(input: string | undefined): string | undefined {
  if (!input) return undefined;
  const s = input.trim();
  if (!s) return undefined;
  if (/^PERP_.+_.+$/i.test(s)) return s;
  return `PERP_${s.toUpperCase()}_USDC`;
}

// Build `start_date=YYYY-MM-DD&end_date=YYYY-MM-DD` for the trailing `days` days.
export function dateRangeQuery(days: number): string {
  const end = new Date();
  const start = new Date();
  start.setDate(start.getDate() - days);
  const fmt = (d: Date) => d.toISOString().slice(0, 10);
  return `start_date=${fmt(start)}&end_date=${fmt(end)}`;
}

export function startDateDaysAgo(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() - days);
  return d.toISOString().slice(0, 10);
}

// ── error enrichment ──────────────────────────────────────────────────────────

// Rewrite bare network failures into an actionable, agent-readable message.
// API-envelope errors ("Data API error: …", "Symbol not found: …") and anything
// thrown with a specific message are already actionable and pass through.
export function enrichToolError(err: unknown): never {
  const msg = err instanceof Error ? err.message : String(err);
  if (
    err instanceof TypeError ||
    /failed to fetch|networkerror|load failed|network request failed|aborted|timed? ?out/i.test(msg)
  ) {
    throw new Error(
      `Tool could not reach its data source (network/DNS/timeout) — not a bad parameter. ` +
        `The upstream may be down or rate-limiting this host; retry shortly, or try a ` +
        `different tool that answers the same question. (original: ${msg})`
    );
  }
  throw err;
}

// Construct a read-only live tool. `run` may throw — network/timeout failures are
// enriched so the agent gets guidance instead of a bare "fetch failed".
export function ro(
  name: string,
  description: string,
  inputSchema: LiveToolInputSchema,
  run: (args: Record<string, unknown>) => Promise<LiveToolResult>,
  title: string
): LiveToolDefinition {
  return {
    name,
    title,
    description,
    inputSchema,
    execute: (args) => run(args).catch(enrichToolError),
  };
}

// ── result formatting (provenance consistent with provenance.ts footers) ─────

export function jsonResult(payload: unknown, source: string | string[]): LiveToolResult {
  const sources = Array.isArray(source) ? source.join(' + ') : source;
  const body = JSON.stringify(payload ?? null);
  return {
    content: [
      {
        type: 'text',
        text: `${body}\n\n---\n*provenance: live · source=${sources} · fetched ${new Date().toISOString()}*`,
      },
    ],
  };
}

// ── TTL cache ─────────────────────────────────────────────────────────────────
// The hosted server has no client-side SWR dedupe and the Public Info API bills
// every query a weight against a per-IP pool, so identical calls are cached
// in-memory with a short TTL. Entries are capped; expired and oldest entries are
// evicted lazily on write.

export const LIVE_TTL_MS = 30_000;
export const ANALYTICS_TTL_MS = 300_000;
const MAX_CACHE_ENTRIES = 500;

interface CacheEntry {
  value: unknown;
  expires: number;
}

const cache = new Map<string, CacheEntry>();

export function cacheKey(toolName: string, normalizedArgs: unknown): string {
  return `${toolName}:${JSON.stringify(normalizedArgs ?? {})}`;
}

export async function withCache<T>(key: string, ttlMs: number, fn: () => Promise<T>): Promise<T> {
  const now = Date.now();
  const hit = cache.get(key);
  if (hit) {
    if (hit.expires > now) return hit.value as T;
    cache.delete(key);
  }
  const value = await fn();
  cache.set(key, { value, expires: Date.now() + ttlMs });
  if (cache.size > MAX_CACHE_ENTRIES) {
    const deadline = Date.now();
    for (const [k, v] of cache) {
      if (cache.size <= MAX_CACHE_ENTRIES) break;
      if (v.expires <= deadline) cache.delete(k);
    }
    while (cache.size > MAX_CACHE_ENTRIES) {
      const oldest = cache.keys().next().value;
      if (oldest === undefined) break;
      cache.delete(oldest);
    }
  }
  return value;
}

export function clearLiveCache(): void {
  cache.clear();
}

// Test hook: current entry count, for asserting the eviction cap.
export function liveCacheSize(): number {
  return cache.size;
}

// ── fetchers (envelope unwrap + rate-limit hints) ─────────────────────────────

const RATE_LIMIT_HINT =
  'Public Info API queries are billed by weight against a 1200/min per-IP pool ' +
  '(most market queries w1-2, accountState/portfolio w5, topAddresses w10, ' +
  'platformPositions w20). Identical calls are cached server-side for 30s — ' +
  'wait for the rate-limit window to reset and retry, or use a lighter tool.';

function httpError(res: Response, url: string): Error {
  if (res.status === 429) {
    return new Error(`Rate limited by ${url} (HTTP 429). ${RATE_LIMIT_HINT}`);
  }
  return new Error(`${res.status} ${res.statusText} (${url})`);
}

interface EvmEnvelope<T> {
  success: boolean;
  data: T;
  code?: string;
  message?: string;
  retry_after?: number;
}

function unwrapEvm<T>(json: unknown, fallback: string): T {
  if (!json || typeof json !== 'object' || !('success' in json)) {
    return json as T;
  }
  const env = json as EvmEnvelope<T>;
  if (env.success === false) {
    const detail = env.code || env.message || fallback;
    if (/rate.?limit/i.test(detail)) {
      const retry = env.retry_after
        ? ` Retry after ${new Date(env.retry_after).toISOString()}.`
        : '';
      throw new Error(`Rate limit exceeded: ${detail}.${retry} ${RATE_LIMIT_HINT}`);
    }
    throw new Error(detail);
  }
  return env.data;
}

async function getJson(url: string): Promise<unknown> {
  const res = await fetch(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
  if (!res.ok) throw httpError(res, url);
  return res.json();
}

// EVM REST GET — Orderly envelope `{ success, data, code?, message? }`.
export async function fetchEvmGet<T>(path: string): Promise<T> {
  const url = `${EVM_API_URL}${path}`;
  const json = await getJson(url);
  return unwrapEvm<T>(json, `API error (${url})`);
}

// EVM Public Info POST query — POST /v1/public/query body `{ type, ...params }`.
export async function fetchEvmQuery<T>(type: string, params: Record<string, unknown>): Promise<T> {
  const url = `${EVM_API_URL}/v1/public/query`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ type, ...params }),
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (!res.ok) throw httpError(res, url);
  const json = (await res.json()) as unknown;
  return unwrapEvm<T>(json, `Public Info API error (${url})`);
}

// Query Service GET — envelope `{ success, data, err_code?, err_msg? }`.
export async function fetchQueryGet<T>(path: string): Promise<T> {
  const url = `${QUERY_SERVICE_URL}${path}`;
  const res = await fetch(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
  if (!res.ok) throw httpError(res, url);
  const json = (await res.json()) as {
    success: boolean;
    data: T;
    err_msg?: string;
  };
  if (!json.success) {
    throw new Error(json.err_msg || `Failed to fetch data (${url})`);
  }
  return json.data;
}

// Data API GET — bare payload on success, but some errors arrive as a 200 body of
// `{ success: false, code, message }`. Surface that as a thrown error so a tool
// never hands an agent an `undefined` derived from an error object.
export async function fetchDataApi<T>(path: string): Promise<T> {
  const url = `${DATA_API_URL}${path}`;
  const json = await getJson(url);
  if (json && typeof json === 'object' && (json as { success?: unknown }).success === false) {
    const env = json as { code?: string | number; message?: string };
    throw new Error(`Data API error: ${env.message || env.code || 'request failed'}`);
  }
  return json as T;
}

// Dashboard Query Service POST /events_v2 — raw versioned event payload (the MCP
// port intentionally does NOT flatten the v1/v2/v3 event variants).
export async function fetchEventsV2<T>(body: Record<string, unknown>): Promise<T> {
  const url = `${QUERY_SERVICE_URL}/events_v2`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (!res.ok) throw httpError(res, url);
  const json = (await res.json()) as { success: boolean; data: T; message?: string };
  if (!json.success) {
    throw new Error(json.message || 'Failed to fetch events');
  }
  return json.data;
}

// ── symbol resolution ─────────────────────────────────────────────────────────
// The public APIs answer a non-existent symbol with `{ success: true }` and
// null/missing data instead of an error, which would reach an agent as a
// misleading success. `resolveSymbol` probes /v1/public/info/{symbol}; when that
// is empty it falls back to the active market list to resolve a broker-suffixed
// variant (e.g. PERP_AAPL_USDC_mythos) or an alternate quote — and throws a
// clear, agent-actionable error when the symbol truly does not exist.

type InfoPayload = Record<string, unknown> | null;

async function safeFetchInfo(s: string): Promise<InfoPayload> {
  try {
    // encodeURIComponent at the URL boundary: a hostile symbol ("PERP_X?y=1",
    // "PERP_A/../../v1/public/query") must stay one path segment — never a
    // query injection or traversal re-target.
    const info = await fetchEvmGet<InfoPayload>(`/v1/public/info/${encodeURIComponent(s)}`);
    return info && typeof info === 'object' && Object.keys(info).length > 0 ? info : null;
  } catch {
    return null;
  }
}

// Find a single broker-suffixed / alternate-quote variant of `norm` in the active
// market list. Throws an actionable error on ambiguity or no match.
async function resolveViaMarketList(input: string | undefined, norm: string): Promise<string> {
  const base = norm.split('_')[1] ?? '';
  const prefix = `PERP_${base.toUpperCase()}_`;
  let candidates: string[] = [];
  try {
    const data = await fetchEvmGet<{ rows?: { symbol?: string }[] }>('/v1/public/futures_market');
    const rows = data?.rows ?? [];
    candidates = rows
      .map((r) => r?.symbol)
      .filter(
        (s): s is string =>
          !!s && s.toUpperCase() !== norm.toUpperCase() && s.toUpperCase().startsWith(prefix)
      );
  } catch {
    // market list unreachable → fall through to the not-found error
  }
  if (candidates.length === 1) return candidates[0];
  const hint =
    candidates.length > 1
      ? ` Multiple active symbols match: ${candidates.slice(0, 5).join(', ')}` +
        `${candidates.length > 5 ? ` (+${candidates.length - 5} more)` : ''} — pass the full symbol.`
      : ' Call get_markets() to list active symbols.';
  throw new Error(`Symbol not found: ${input ?? ''}.${hint}`);
}

// Validate + normalise a required perp symbol, returning the resolved full symbol
// plus the info payload (reused by get_symbol_info, avoiding a second fetch).
// Resolution results are cached like tool results to save weight on repeats.
export async function resolveSymbol(
  input: string | undefined
): Promise<{ symbol: string; info: InfoPayload }> {
  const norm = normalizeSymbol(input);
  if (!norm) throw new Error('symbol is required.');
  return withCache(cacheKey('__resolveSymbol', { norm }), LIVE_TTL_MS, async () => {
    const info = await safeFetchInfo(norm);
    if (info) return { symbol: norm, info };
    const resolved = await resolveViaMarketList(input, norm);
    return { symbol: resolved, info: await safeFetchInfo(resolved) };
  });
}
