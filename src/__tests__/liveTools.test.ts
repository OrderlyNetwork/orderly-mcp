import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { accountLiveTools } from '../tools/liveAccount.js';
import { analyticsLiveTools } from '../tools/liveAnalytics.js';
import {
  cacheKey,
  clearLiveCache,
  EVM_API_URL,
  enrichToolError,
  liveCacheSize,
  LIVE_TTL_MS,
  normalizeSymbol,
  QUERY_SERVICE_URL,
  withCache,
} from '../tools/liveApi.js';
import { marketLiveTools } from '../tools/liveMarket.js';
import { LIVE_TOOLS, liveToolByName, liveToolListEntry } from '../tools/liveTools.js';

const fetchMock = vi.fn();

const EVM_QUERY_URL = `${EVM_API_URL}/v1/public/query`;
const ACCOUNT_ID = `0x${'a'.repeat(64)}`;
const WALLET = `0x${'b'.repeat(40)}`;

function evmOk(data: unknown) {
  return { ok: true, status: 200, json: async () => ({ success: true, data }) };
}

function envelopeFailure(code: string, message: string) {
  return { ok: true, status: 200, json: async () => ({ success: false, code, message }) };
}

function payloadOf(result: { content: Array<{ type: string; text: string }> }): unknown {
  const text = result.content[0].text;
  return JSON.parse(text.split('\n\n---\n')[0]);
}

function footerOf(result: { content: Array<{ type: string; text: string }> }): string {
  return result.content[0].text.split('\n\n---\n')[1] ?? '';
}

function bodyOf(callIndex: number): Record<string, unknown> {
  const init = fetchMock.mock.calls[callIndex][1] as { body?: string };
  return JSON.parse(init.body ?? '{}');
}

function urlOf(callIndex: number): string {
  return fetchMock.mock.calls[callIndex][0] as string;
}

function tool(name: string) {
  const found = liveToolByName.get(name);
  if (!found) throw new Error(`missing live tool: ${name}`);
  return found;
}

const realDateNow = Date.now.bind(Date);
let nowOffset = 0;

beforeEach(() => {
  clearLiveCache();
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  nowOffset = 0;
  vi.spyOn(Date, 'now').mockImplementation(() => realDateNow() + nowOffset);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('live tool registration', () => {
  const expectedNames = [
    'get_account_state',
    'get_agent_context',
    'get_dashboard_main',
    'get_events',
    'get_fund_flows_by_broker',
    'get_funding_comparison',
    'get_funding_rates',
    'get_insurance_fund',
    'get_leaderboard',
    'get_market_detail',
    'get_market_summary',
    'get_markets',
    'get_platform_positions',
    'get_portfolio',
    'get_position_context',
    'get_positions',
    'get_recent_liquidations',
    'get_symbol_info',
    'get_top_traders',
    'get_tvl_by_chain',
    'get_whale_context',
    'resolve_address',
  ].sort();

  it('ships the curated 22-tool live surface', () => {
    expect(marketLiveTools).toHaveLength(10);
    expect(accountLiveTools).toHaveLength(8);
    expect(analyticsLiveTools).toHaveLength(4);
    expect(LIVE_TOOLS.map((t) => t.name).sort()).toEqual(expectedNames);
    expect(liveToolByName.size).toBe(22);
  });

  it('gives every live tool a title, agent-grade description, and object schema', () => {
    for (const t of LIVE_TOOLS) {
      expect(t.title, t.name).toBeTruthy();
      expect(t.description.split(/\s+/).filter(Boolean).length, t.name).toBeGreaterThanOrEqual(40);
      expect(t.inputSchema, t.name).toMatchObject({ type: 'object' });
      expect(typeof t.inputSchema.properties, t.name).toBe('object');
      const required = (t.inputSchema.required ?? []) as string[];
      const properties = t.inputSchema.properties as Record<string, unknown>;
      for (const key of required) {
        expect(properties, `${t.name}.${key}`).toHaveProperty(key);
      }
      expect(typeof t.execute, t.name).toBe('function');
    }
  });

  it('registers list entries as read-only but open-world', () => {
    for (const t of LIVE_TOOLS) {
      expect(liveToolListEntry(t), t.name).toMatchObject({
        name: t.name,
        description: t.description,
        inputSchema: t.inputSchema,
        annotations: {
          title: t.title,
          readOnlyHint: true,
          destructiveHint: false,
          idempotentHint: true,
          openWorldHint: true,
        },
      });
    }
  });
});

describe('normalizeSymbol', () => {
  it('wraps bare base ticks into the canonical USDC perp', () => {
    expect(normalizeSymbol('BTC')).toBe('PERP_BTC_USDC');
    expect(normalizeSymbol('eth')).toBe('PERP_ETH_USDC');
    expect(normalizeSymbol(' BTC ')).toBe('PERP_BTC_USDC');
  });

  it('passes full symbols through with casing preserved', () => {
    expect(normalizeSymbol('PERP_BTC_USDC')).toBe('PERP_BTC_USDC');
    expect(normalizeSymbol('perp_aapl_usdc_mythos')).toBe('perp_aapl_usdc_mythos');
  });

  it('returns undefined for empty input', () => {
    expect(normalizeSymbol(undefined)).toBeUndefined();
    expect(normalizeSymbol('')).toBeUndefined();
  });
});

describe('enrichToolError', () => {
  it('rewrites network failures into an actionable message', () => {
    expect(() => enrichToolError(new TypeError('fetch failed'))).toThrow(
      /could not reach its data source.*fetch failed/s
    );
  });

  it('passes specific API errors through untouched', () => {
    const err = new Error('Symbol not found: XYZ.');
    expect(() => enrichToolError(err)).toThrow(err);
  });
});

describe('envelope unwrap and error handling', () => {
  it('throws on success:false with the API code', async () => {
    fetchMock.mockResolvedValue(envelopeFailure('BAD_THING', 'boom'));
    await expect(tool('get_market_summary').execute({})).rejects.toThrow('BAD_THING');
  });

  it('turns HTTP 429 into a weight/rate-limit hint', async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 429, statusText: 'Too Many Requests' });
    await expect(tool('get_market_summary').execute({})).rejects.toThrow(
      /Rate limited.*429.*1200\/min/s
    );
  });

  it('rewrites network TypeErrors from tools into the actionable message', async () => {
    fetchMock.mockRejectedValue(new TypeError('fetch failed'));
    await expect(tool('get_market_summary').execute({})).rejects.toThrow(
      /could not reach its data source/s
    );
  });

  it('surfaces Data API success:false envelopes', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ success: false, message: 'nope' }),
    });
    await expect(tool('get_tvl_by_chain').execute({})).rejects.toThrow('Data API error: nope');
  });
});

describe('TTL cache', () => {
  it('avoids a second fetch within the TTL', async () => {
    fetchMock.mockResolvedValue(evmOk({ total_24h_volume: '1' }));
    await tool('get_market_summary').execute({});
    await tool('get_market_summary').execute({});
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('refetches after expiry', async () => {
    fetchMock.mockResolvedValue(evmOk({ total_24h_volume: '1' }));
    await tool('get_market_summary').execute({});
    nowOffset += LIVE_TTL_MS + 1;
    await tool('get_market_summary').execute({});
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('keys distinct args separately', async () => {
    fetchMock.mockResolvedValue(evmOk({ rows: [] }));
    await tool('get_top_traders').execute({ limit: 10 });
    await tool('get_top_traders').execute({ limit: 20 });
    await tool('get_top_traders').execute({ limit: 10 });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('clearLiveCache empties the cache', async () => {
    fetchMock.mockResolvedValue(evmOk({ total_24h_volume: '1' }));
    await tool('get_market_summary').execute({});
    clearLiveCache();
    await tool('get_market_summary').execute({});
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('withCache honors the toolName+args key', async () => {
    const fn = vi.fn(async () => 'value');
    const k1 = cacheKey('t', { a: 1 });
    const k2 = cacheKey('t', { a: 2 });
    expect(k1).not.toBe(k2);
    await withCache(k1, LIVE_TTL_MS, fn);
    await withCache(k1, LIVE_TTL_MS, fn);
    await withCache(k2, LIVE_TTL_MS, fn);
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it('does not cache failures', async () => {
    fetchMock.mockResolvedValue(envelopeFailure('BAD', 'x'));
    await expect(tool('get_market_summary').execute({})).rejects.toThrow('BAD');
    fetchMock.mockResolvedValue(evmOk({ ok: true }));
    const result = await tool('get_market_summary').execute({});
    expect(payloadOf(result)).toEqual({ ok: true });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('evicts the oldest entries beyond the 500-entry cap', async () => {
    const fn = vi.fn(async () => 'v');
    for (let i = 0; i <= 500; i += 1) {
      await withCache(cacheKey('evict', { i }), LIVE_TTL_MS, fn);
    }
    expect(liveCacheSize()).toBe(500);
    // The oldest key was evicted: reading it refetches and re-inserts.
    await withCache(cacheKey('evict', { i: 0 }), LIVE_TTL_MS, fn);
    expect(fn).toHaveBeenCalledTimes(502);
    // The newest key is retained: reading it is a cache hit.
    await withCache(cacheKey('evict', { i: 500 }), LIVE_TTL_MS, fn);
    expect(fn).toHaveBeenCalledTimes(502);
    expect(liveCacheSize()).toBe(500);
  });
});

describe('symbol resolution end-to-end', () => {
  it('normalizes BTC to PERP_BTC_USDC for get_symbol_info', async () => {
    fetchMock.mockResolvedValue(evmOk({ symbol: 'PERP_BTC_USDC', base_imr: '0.05' }));
    const result = await tool('get_symbol_info').execute({ symbol: 'BTC' });
    expect(urlOf(0)).toBe(`${EVM_API_URL}/v1/public/info/PERP_BTC_USDC`);
    expect(payloadOf(result)).toMatchObject({ symbol: 'PERP_BTC_USDC', base_imr: '0.05' });
    expect(footerOf(result)).toContain('provenance: live');
    expect(footerOf(result)).toContain('/v1/public/info/');
    expect(footerOf(result)).toContain('fetched ');
  });

  it('passes the resolved symbol into the marketDetail query', async () => {
    fetchMock
      .mockResolvedValueOnce(evmOk({ symbol: 'PERP_BTC_USDC' }))
      .mockResolvedValueOnce(evmOk({ symbol: 'PERP_BTC_USDC', market_info: {} }));
    await tool('get_market_detail').execute({ symbol: 'btc', include: ['market_info'] });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(urlOf(1)).toBe(EVM_QUERY_URL);
    expect(bodyOf(1)).toMatchObject({
      type: 'marketDetail',
      symbol: 'PERP_BTC_USDC',
      include: ['market_info'],
    });
  });

  it('throws an actionable error for unknown symbols', async () => {
    fetchMock.mockResolvedValue(evmOk(null));
    await expect(tool('get_symbol_info').execute({ symbol: 'NOPE' })).rejects.toThrow(
      /Symbol not found: NOPE.*get_markets/s
    );
  });

  it('percent-encodes a query-injecting symbol in the info-probe URL', async () => {
    fetchMock.mockResolvedValue(evmOk(null));
    await expect(
      tool('get_symbol_info').execute({ symbol: 'PERP_BTC_USDC?injected=1' })
    ).rejects.toThrow(/Symbol not found/);
    expect(urlOf(0)).toBe(`${EVM_API_URL}/v1/public/info/PERP_BTC_USDC%3Finjected%3D1`);
    expect(urlOf(0)).not.toContain('?injected=1');
    expect(urlOf(1)).toBe(`${EVM_API_URL}/v1/public/futures_market`);
  });

  it('keeps a traversal symbol inside the info path segment', async () => {
    fetchMock.mockResolvedValue(evmOk(null));
    await expect(
      tool('get_symbol_info').execute({ symbol: 'PERP_A_B/../../v1/public/query' })
    ).rejects.toThrow(/Symbol not found/);
    expect(urlOf(0)).toBe(`${EVM_API_URL}/v1/public/info/PERP_A_B%2F..%2F..%2Fv1%2Fpublic%2Fquery`);
    const probeUrl = new URL(urlOf(0));
    expect(probeUrl.pathname).toBe('/v1/public/info/PERP_A_B%2F..%2F..%2Fv1%2Fpublic%2Fquery');
  });

  it('leaves a well-formed broker-suffixed symbol in a clean info path', async () => {
    fetchMock.mockResolvedValue(evmOk({ symbol: 'PERP_AAPL_USDC_mythos' }));
    await tool('get_symbol_info').execute({ symbol: 'PERP_AAPL_USDC_mythos' });
    expect(urlOf(0)).toBe(`${EVM_API_URL}/v1/public/info/PERP_AAPL_USDC_mythos`);
  });

  it('lists broker-suffixed candidates when the market list is ambiguous', async () => {
    fetchMock.mockResolvedValueOnce(evmOk(null)).mockResolvedValueOnce(
      evmOk({
        rows: [
          { symbol: 'PERP_AAPL_USDC' },
          { symbol: 'PERP_AAPL_USDC_mythos' },
          { symbol: 'PERP_AAPL_USDC_other' },
          { symbol: 'PERP_BTC_USDC' },
        ],
      })
    );
    const error = await tool('get_symbol_info')
      .execute({ symbol: 'AAPL' })
      .catch((e) => e);
    expect(error).toBeInstanceOf(Error);
    const message = (error as Error).message;
    expect(message).toContain('Symbol not found: AAPL.');
    expect(message).toContain(
      'Multiple active symbols match: PERP_AAPL_USDC_mythos, PERP_AAPL_USDC_other'
    );
    expect(message).toContain('pass the full symbol');
  });
});

describe('cache key normalization', () => {
  it('cache-hits get_symbol_info across symbol casing', async () => {
    fetchMock.mockResolvedValue(evmOk({ symbol: 'PERP_BTC_USDC', base_imr: '0.05' }));
    const first = await tool('get_symbol_info').execute({ symbol: 'btc' });
    const second = await tool('get_symbol_info').execute({ symbol: 'BTC' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(payloadOf(second)).toEqual(payloadOf(first));
  });

  it('shares one cache entry across symbol casing for resolveSymbol-backed tools', async () => {
    for (const name of ['get_market_detail', 'get_recent_liquidations', 'get_platform_positions']) {
      clearLiveCache();
      fetchMock.mockReset();
      fetchMock
        .mockResolvedValueOnce(evmOk({ symbol: 'PERP_BTC_USDC' }))
        .mockResolvedValueOnce(evmOk({ echoed: name }));
      const first = await tool(name).execute({ symbol: 'btc' });
      const second = await tool(name).execute({ symbol: 'BTC' });
      // One info probe + one query for the pair: the second call adds no fetch.
      expect(fetchMock, name).toHaveBeenCalledTimes(2);
      expect(payloadOf(second), name).toEqual(payloadOf(first));
    }
  });
});

describe('get_markets end-to-end', () => {
  beforeEach(() => {
    fetchMock.mockImplementation(async (url: string) => {
      if (url.endsWith('/v1/public/futures_market')) {
        return evmOk({
          rows: [
            {
              symbol: 'PERP_BTC_USDC',
              mark_price: '100',
              open_interest: '2',
              '24h_volume': '10',
              '24h_amount': '1000',
            },
            {
              symbol: 'PERP_ETH_USDC',
              mark_price: '10',
              open_interest: '5',
              '24h_volume': '100',
              '24h_amount': '500',
            },
          ],
        });
      }
      if (url.endsWith('/v1/public/market_info/price_changes')) {
        return evmOk({
          rows: [{ symbol: 'PERP_BTC_USDC', last_price: '110', '24h': '100' }],
        });
      }
      if (url.endsWith('/v1/public/market_info/traders_open_interests')) {
        return evmOk({ rows: [{ symbol: 'PERP_BTC_USDC', long_oi: '3', short_oi: '1' }] });
      }
      throw new Error(`unexpected url: ${url}`);
    });
  });

  it('ranks, converts units, and trims to the symbol set', async () => {
    const result = await tool('get_markets').execute({ limit: 1 });
    expect(fetchMock).toHaveBeenCalledTimes(3);
    const payload = payloadOf(result) as {
      markets: Array<Record<string, unknown>>;
      priceChanges: Array<Record<string, unknown>>;
      openInterest: Array<Record<string, unknown>>;
    };
    expect(payload.markets).toHaveLength(1);
    expect(payload.markets[0].symbol).toBe('PERP_BTC_USDC');
    expect(payload.markets[0].volume_24h_usd).toBe(1000);
    expect(payload.markets[0].volume_24h_base).toBe(10);
    expect(payload.markets[0].open_interest_usd).toBe(200);
    expect(payload.markets[0]['24h_amount']).toBeUndefined();
    expect(payload.priceChanges).toHaveLength(1);
    expect(payload.priceChanges[0].change_24h_pct).toBe(10);
    expect(payload.openInterest).toHaveLength(1);
    expect(payload.openInterest[0].long_oi_usd).toBe(300);
    expect(footerOf(result)).toContain('/v1/public/futures_market');
  });

  it('filters by search', async () => {
    const result = await tool('get_markets').execute({ search: 'eth' });
    const payload = payloadOf(result) as { markets: Array<Record<string, unknown>> };
    expect(payload.markets.map((m) => m.symbol)).toEqual(['PERP_ETH_USDC']);
  });
});

describe('get_agent_context end-to-end', () => {
  it('posts the agentContext query and returns the bundle', async () => {
    fetchMock.mockResolvedValue(
      evmOk({
        account: { account_id: ACCOUNT_ID, account_value: '50000.5', open_order_count: 7 },
        positions: [],
        markets: [],
      })
    );
    const result = await tool('get_agent_context').execute({ address: WALLET });
    expect(urlOf(0)).toBe(EVM_QUERY_URL);
    expect(bodyOf(0)).toEqual({ type: 'agentContext', address: WALLET });
    expect(payloadOf(result)).toMatchObject({
      account: { account_value: '50000.5', open_order_count: 7 },
    });
    expect(footerOf(result)).toContain(EVM_QUERY_URL);
  });

  it('requires an address', async () => {
    await expect(tool('get_agent_context').execute({})).rejects.toThrow(/address is required/);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('get_position_context end-to-end', () => {
  it('normalizes the symbol and posts positionContext', async () => {
    fetchMock.mockResolvedValue(evmOk({ positions: [] }));
    await tool('get_position_context').execute({ address: WALLET, symbol: 'BTC' });
    expect(bodyOf(0)).toMatchObject({ type: 'positionContext', symbol: 'PERP_BTC_USDC' });
  });
});

describe('get_events', () => {
  it('clamps the time range to 31 days and returns raw events', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        success: true,
        data: {
          events: [{ id: 1 }],
          trading_event_next_cursor: null,
          page_size_limit: 100,
          trades_count: 1,
        },
      }),
    });
    const day = 24 * 3600;
    const result = await tool('get_events').execute({
      account_id: ACCOUNT_ID,
      from_time: 0,
      to_time: 60 * day,
    });
    expect(urlOf(0)).toBe(`${QUERY_SERVICE_URL}/events_v2`);
    expect(bodyOf(0)).toMatchObject({
      account_id: ACCOUNT_ID,
      from_time: 60 * day - 31 * day,
      to_time: 60 * day,
    });
    expect(payloadOf(result)).toMatchObject({ trades_count: 1 });
  });

  it('requires an account_id', async () => {
    await expect(tool('get_events').execute({})).rejects.toThrow(/account_id is required/);
  });
});

describe('resolve_address', () => {
  it('rejects unrecognized identifiers', async () => {
    await expect(tool('resolve_address').execute({ address: 'not-an-address' })).rejects.toThrow(
      /Unrecognized identifier/
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('wraps an account ID lookup in a single-element array', async () => {
    fetchMock.mockResolvedValue(evmOk({ account_id: ACCOUNT_ID, broker_id: 'orderly' }));
    const result = await tool('resolve_address').execute({ address: ACCOUNT_ID });
    expect(urlOf(0)).toBe(`${EVM_API_URL}/v1/public/account?account_id=${ACCOUNT_ID}`);
    expect(payloadOf(result)).toEqual([{ account_id: ACCOUNT_ID, broker_id: 'orderly' }]);
  });
});
