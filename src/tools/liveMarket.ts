// Live market/protocol tools ported from the dashboard WebMCP market catalogue.
// All are read-only calls to the Orderly EVM public API (no auth). Results are
// cached in-memory for a short TTL to respect the API's weight-based rate limits.

import {
  asString,
  cacheKey,
  clampInt,
  CANDLE_INTERVALS,
  EVM_API_URL,
  fetchEvmGet,
  fetchEvmQuery,
  jsonResult,
  LIVE_TTL_MS,
  normalizeSymbol,
  resolveSymbol,
  ro,
  withCache,
} from './liveApi.js';

const LIVE_NOTE =
  ' Read-only live call to the Orderly public API (no auth); identical calls are cached server-side.';

const QUERY_SOURCE = `${EVM_API_URL}/v1/public/query`;

type Row = Record<string, unknown> & { symbol: string };

// Coerce a numeric-string API field; null when missing/not finite.
function numOrNull(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

// Each endpoint returns either a bare array or the `{ rows: [...] }` EVM
// envelope; normalise to a plain row array.
function asArr(x: unknown): Row[] {
  if (x && typeof x === 'object' && 'rows' in x) {
    const rows = (x as { rows?: unknown }).rows;
    if (Array.isArray(rows)) return rows as Row[];
  }
  return Array.isArray(x) ? (x as Row[]) : [];
}

const CHANGE_WINDOWS: [string, string][] = [
  ['5m', 'change_5m_pct'],
  ['30m', 'change_30m_pct'],
  ['1h', 'change_1h_pct'],
  ['4h', 'change_4h_pct'],
  ['24h', 'change_24h_pct'],
  ['3d', 'change_3d_pct'],
  ['7d', 'change_7d_pct'],
  ['30d', 'change_30d_pct'],
];

interface RawBundle {
  markets: Row[];
  priceChanges: Row[];
  openInterest: Row[];
}

// One cached upstream fetch (30s TTL) shared by every get_markets arg variant;
// filtering/sorting/normalisation is a pure post-step so arg variants do not
// multiply upstream calls.
async function fetchRawBundle(): Promise<RawBundle> {
  const [marketsRaw, priceChangesRaw, openInterestRaw] = await Promise.all([
    fetchEvmGet<unknown>('/v1/public/futures_market'),
    fetchEvmGet<unknown>('/v1/public/market_info/price_changes'),
    fetchEvmGet<unknown>('/v1/public/market_info/traders_open_interests'),
  ]);
  return {
    markets: asArr(marketsRaw),
    priceChanges: asArr(priceChangesRaw),
    openInterest: asArr(openInterestRaw),
  };
}

interface MarketsQuery {
  search?: string;
  sortBy: string;
  limit: number;
  desc: boolean;
}

function buildMarketsResponse(bundle: RawBundle, q: MarketsQuery) {
  let markets = bundle.markets;
  const { priceChanges, openInterest } = bundle;

  // Percent change from last_price to the price `window` ago (null when unavailable).
  // The upstream lookback keys ('5m', '1h', '24h', …) hold prices, not changes.
  const pctChange = (r: Row | undefined, window: string): number | null => {
    const last = numOrNull(r?.last_price);
    const prev = numOrNull(r?.[window]);
    if (last === null || prev === null || prev === 0) return null;
    return ((last - prev) / prev) * 100;
  };
  // Open interest notional: base-token quantity * mark price (same as the UI column).
  const oiUsd = (m: Row): number | null => {
    const base = numOrNull(m.open_interest);
    const mark = numOrNull(m.mark_price);
    return base !== null && mark !== null ? base * mark : null;
  };
  const markBySym = new Map<string, number | null>(
    markets.map((m) => [m.symbol, numOrNull(m.mark_price)])
  );
  const changeBySym = new Map<string, Row>(priceChanges.map((r): [string, Row] => [r.symbol, r]));

  if (q.search) {
    markets = markets.filter((m) => m.symbol.toLowerCase().includes(q.search!.toLowerCase()));
  }

  // Upstream semantics: '24h_volume' / 'open_interest' are base-token quantities,
  // '24h_amount' is USD notional, and the price_changes lookback keys hold prices.
  // Rank on converted, unit-explicit metrics; an unknown sort_by leaves the list
  // in API order rather than silently ranking by an unintended field.
  const metric: Record<string, (m: Row) => number> = {
    volume_24h_usd: (m) => numOrNull(m['24h_amount']) ?? 0,
    volume_24h_base: (m) => numOrNull(m['24h_volume']) ?? 0,
    change_24h_pct: (m) => pctChange(changeBySym.get(m.symbol), '24h') ?? 0,
    open_interest_usd: (m) => oiUsd(m) ?? 0,
    open_interest_base: (m) => numOrNull(m.open_interest) ?? 0,
  };
  if (q.sortBy === 'symbol') {
    markets = [...markets].sort((a, b) => a.symbol.localeCompare(b.symbol) * (q.desc ? -1 : 1));
  } else if (Object.prototype.hasOwnProperty.call(metric, q.sortBy)) {
    const key = metric[q.sortBy];
    markets = [...markets].sort((a, b) => (key(b) - key(a)) * (q.desc ? 1 : -1));
  }

  if (q.limit > 0) markets = markets.slice(0, q.limit);
  const keep = new Set(markets.map((m) => m.symbol));

  // Emit unit-explicit field names; the raw upstream keys are dropped so agents
  // cannot mistake base-token quantities for USD, or lookback prices for changes.
  const normalizedMarkets = markets.map((m) => {
    const { '24h_volume': base, '24h_amount': usd, open_interest: oi, ...rest } = m;
    return {
      ...rest,
      volume_24h_base: numOrNull(base),
      volume_24h_usd: numOrNull(usd),
      open_interest_base: numOrNull(oi),
      open_interest_usd: oiUsd(m),
    };
  });
  const normalizedChanges = priceChanges
    .filter((r) => keep.has(r.symbol))
    .map((r) => {
      const row: Record<string, unknown> = {
        symbol: r.symbol,
        last_price: numOrNull(r.last_price),
      };
      for (const [window, field] of CHANGE_WINDOWS) row[field] = pctChange(r, window);
      return row;
    });
  const normalizedOi = openInterest
    .filter((r) => keep.has(r.symbol))
    .map((r) => {
      const mark = markBySym.get(r.symbol) ?? null;
      const long = numOrNull(r.long_oi);
      const short = numOrNull(r.short_oi);
      return {
        symbol: r.symbol,
        long_oi_base: long,
        short_oi_base: short,
        long_oi_usd: long !== null && mark !== null ? long * mark : null,
        short_oi_usd: short !== null && mark !== null ? short * mark : null,
      };
    });

  return {
    markets: normalizedMarkets,
    priceChanges: normalizedChanges,
    openInterest: normalizedOi,
  };
}

export const marketLiveTools = [
  ro(
    'get_markets',
    `Snapshot of all active Orderly perpetual markets combining the futures market list, ` +
      `24h price changes, and per-symbol open interest. Returns an object { markets, ` +
      `priceChanges, openInterest }. Each market row reports 24h volume as volume_24h_usd ` +
      `(USD notional) and volume_24h_base (base-token quantity), and open interest as ` +
      `open_interest_usd (notional, oi * mark_price) and open_interest_base (base-token ` +
      `quantity); the raw upstream names 24h_amount / 24h_volume / open_interest are not ` +
      `returned. priceChanges rows report percent changes per window (change_5m_pct … ` +
      `change_30d_pct) computed from last_price, not the raw lookback prices; openInterest ` +
      `rows report long_oi_base / short_oi_base plus long_oi_usd / short_oi_usd. Optional ` +
      `search (a case-insensitive substring on the symbol), sort_by (volume_24h_usd | ` +
      `volume_24h_base | change_24h_pct | open_interest_usd | open_interest_base | symbol), ` +
      `limit (max 200), and desc (default true) filter and rank the markets and trim the ` +
      `priceChanges / openInterest arrays to the same symbol set; defaults to the top 50 ` +
      `markets by USD volume. Use when you need a current market overview, symbol ` +
      `discovery, top movers, or open-interest ranking; for one symbol's orderbook or ` +
      `candles use get_market_detail, for platform totals use get_market_summary, and for ` +
      `historical daily totals use get_dashboard_main.${LIVE_NOTE}`,
    {
      type: 'object',
      properties: {
        search: {
          type: 'string',
          description: 'Case-insensitive substring on the symbol (e.g. "btc", "sol", "perp_btc").',
        },
        sort_by: {
          type: 'string',
          enum: [
            'volume_24h_usd',
            'volume_24h_base',
            'change_24h_pct',
            'open_interest_usd',
            'open_interest_base',
            'symbol',
          ],
          description:
            'Rank markets by this metric (default: volume_24h_usd). volume_24h_usd is ' +
            'USD notional; volume_24h_base is base-token quantity; change_24h_pct is the ' +
            'percent price change over 24h; open_interest_usd is OI notional, ' +
            'open_interest_base is OI in base-token quantity.',
        },
        limit: {
          type: 'number',
          description: 'Max markets to return after filter/sort (default 50; max 200).',
        },
        desc: { type: 'boolean', description: 'Sort descending (default true).' },
      },
      required: [],
      additionalProperties: false,
    },
    async (args) => {
      const query: MarketsQuery = {
        search: asString(args.search),
        sortBy: asString(args.sort_by) ?? 'volume_24h_usd',
        limit: clampInt(args.limit, 1, 200, 50),
        desc: args.desc !== false,
      };
      const bundle = await withCache(cacheKey('get_markets', {}), LIVE_TTL_MS, fetchRawBundle);
      return jsonResult(buildMarketsResponse(bundle, query), [
        `${EVM_API_URL}/v1/public/futures_market`,
        `${EVM_API_URL}/v1/public/market_info/price_changes`,
        `${EVM_API_URL}/v1/public/market_info/traders_open_interests`,
      ]);
    },
    'Get Perp Markets'
  ),
  ro(
    'get_market_detail',
    `Composite single-symbol market-detail bundle for one perpetual market. Returns only ` +
      `the requested sections (default: all of market info, top-50 orderbook levels, ` +
      `recent trades, funding history, and 168 OHLCV candles) and keeps the payload small ` +
      `when fewer sections are requested. Accepts a base tick (BTC) or full symbol ` +
      `(PERP_BTC_USDC), resolves unknown or ambiguous symbols with an actionable error, ` +
      `and supports candles_interval 5m, 15m, 1h (default), 4h, or 1d. Use when you need ` +
      `orderbook depth, recent trades, funding history, or candles for a single market; ` +
      `for a market universe overview use get_markets, for symbol leverage/tick/lot rules ` +
      `use get_symbol_info, and for an address's exposure to this market use ` +
      `get_position_context.${LIVE_NOTE}`,
    {
      type: 'object',
      properties: {
        symbol: {
          type: 'string',
          description: 'Perp symbol. Accepts a base tick (BTC) or full form (PERP_BTC_USDC).',
        },
        include: {
          type: 'array',
          items: {
            type: 'string',
            enum: ['market_info', 'orderbook', 'recent_trades', 'funding_history', 'candles'],
          },
          description: 'Sections to return; omit for all.',
        },
        candles_interval: {
          type: 'string',
          enum: [...CANDLE_INTERVALS],
          description: `Candle interval (default '1h'). One of: ${CANDLE_INTERVALS.join(', ')}.`,
        },
      },
      required: ['symbol'],
      additionalProperties: false,
    },
    async (args) => {
      const include =
        Array.isArray(args.include) && args.include.length
          ? (args.include as string[])
          : ['market_info', 'orderbook', 'recent_trades', 'funding_history', 'candles'];
      const candlesInterval = asString(args.candles_interval) ?? '1h';
      const symbolArg = asString(args.symbol);
      const data = await withCache(
        cacheKey('get_market_detail', {
          symbol: normalizeSymbol(symbolArg) ?? null,
          include,
          candles_interval: candlesInterval,
        }),
        LIVE_TTL_MS,
        async () => {
          const { symbol } = await resolveSymbol(symbolArg);
          return fetchEvmQuery<unknown>('marketDetail', {
            symbol,
            include,
            orderbook_levels: 50,
            recent_trades_limit: 50,
            funding_history_limit: 100,
            candles_interval: candlesInterval,
            candles_limit: 168,
          });
        }
      );
      return jsonResult(data, QUERY_SOURCE);
    },
    'Get Market Detail'
  ),
  ro(
    'get_symbol_info',
    `Full configuration and trading rules for one perpetual symbol. Returns leverage ` +
      `limits (1/base_imr), margin details, tick and lot sizes, price/quantity precision, ` +
      `and status flags as the symbol info object. Accepts a base tick (BTC) or full symbol ` +
      `(PERP_BTC_USDC), including broker-suffixed symbols, and throws an actionable error ` +
      `with active candidates when the symbol is unknown or ambiguous. Use when you need ` +
      `contract specs for order sizing, price rounding, or leverage limits before placing ` +
      `or simulating an order; for current prices, orderbook, or candles use ` +
      `get_market_detail, for the symbol universe use get_markets, and for live account ` +
      `positions use get_agent_context or get_account_state.${LIVE_NOTE}`,
    {
      type: 'object',
      properties: {
        symbol: { type: 'string', description: 'Perp symbol: base tick (ETH) or full form.' },
      },
      required: ['symbol'],
      additionalProperties: false,
    },
    async (args) => {
      const symbolArg = asString(args.symbol);
      const data = await withCache(
        cacheKey('get_symbol_info', { symbol: normalizeSymbol(symbolArg) ?? null }),
        LIVE_TTL_MS,
        async () => (await resolveSymbol(symbolArg)).info
      );
      return jsonResult(data, `${EVM_API_URL}/v1/public/info/{symbol}`);
    },
    'Get Symbol Info'
  ),
  ro(
    'get_market_summary',
    `Live platform-wide market snapshot for Orderly. Returns 24h volume, open interest, ` +
      `trader counts, and fee totals across all symbols, with per-market price, funding, ` +
      `and volume rows. Use when you need a quick current protocol-wide market health ` +
      `check or aggregate trading activity; for historical daily totals and time series ` +
      `use get_dashboard_main, for single-market metrics and candles use get_market_detail, ` +
      `and for a filterable symbol universe use get_markets.${LIVE_NOTE}`,
    { type: 'object', properties: {}, required: [], additionalProperties: false },
    async () => {
      const data = await withCache(cacheKey('get_market_summary', {}), LIVE_TTL_MS, () =>
        fetchEvmQuery<unknown>('marketSummary', {})
      );
      return jsonResult(data, QUERY_SOURCE);
    },
    'Get Market Summary'
  ),
  ro(
    'get_funding_comparison',
    `Cross-exchange funding rate comparison for perpetual markets. Returns the last ` +
      `funding value plus 1d/7d/30d averages per symbol across venues (Orderly vs. ` +
      `Binance, Bybit, etc.); omit symbol to compare all symbols or pass a base tick ` +
      `(BTC) or full symbol. Use when you need to compare Orderly funding rates with ` +
      `other exchanges, spot funding arbitrage, or judge positioning sentiment; for ` +
      `Orderly's own 8-hour funding-rate history over time use get_funding_rates, and for ` +
      `current market rows use get_markets or get_market_detail.${LIVE_NOTE}`,
    {
      type: 'object',
      properties: {
        symbol: {
          type: 'string',
          description: 'Perp symbol: base tick (BTC) or full form; omit for all.',
        },
      },
      required: [],
      additionalProperties: false,
    },
    async (args) => {
      const symbol = normalizeSymbol(asString(args.symbol));
      const data = await withCache(
        cacheKey('get_funding_comparison', { symbol: symbol ?? null }),
        LIVE_TTL_MS,
        async () => {
          const r = await fetchEvmQuery<unknown>('fundingComparison', symbol ? { symbol } : {});
          return (r as { rows?: unknown[] }).rows ?? r;
        }
      );
      return jsonResult(data, QUERY_SOURCE);
    },
    'Get Funding Comparison'
  ),
  ro(
    'get_recent_liquidations',
    `Recent individual liquidation events for one perpetual symbol, newest-first. Returns ` +
      `side, size, notional, mark/liquidation price, and the liquidated account for up to ` +
      `limit events (default 50, max 500). Accepts a base tick (BTC) or full symbol. Use ` +
      `when you need to monitor liquidation cascades, check recent risk events on a ` +
      `market, or analyze forced selling/buying pressure; for platform-wide open positions ` +
      `use get_platform_positions, for historical account liquidation events use ` +
      `get_events, and for current prices use get_markets.${LIVE_NOTE}`,
    {
      type: 'object',
      properties: {
        symbol: {
          type: 'string',
          description: 'Perp symbol: base tick (BTC) or full form (PERP_BTC_USDC).',
        },
        limit: { type: 'number', description: 'Max events (default 50, max 500).' },
      },
      required: ['symbol'],
      additionalProperties: false,
    },
    async (args) => {
      const limit = clampInt(args.limit, 1, 500, 50);
      const symbolArg = asString(args.symbol);
      const data = await withCache(
        cacheKey('get_recent_liquidations', {
          symbol: normalizeSymbol(symbolArg) ?? null,
          limit,
        }),
        LIVE_TTL_MS,
        async () => {
          const { symbol } = await resolveSymbol(symbolArg);
          return fetchEvmQuery<unknown>('liquidations', { symbol, limit });
        }
      );
      return jsonResult(data, QUERY_SOURCE);
    },
    'Get Recent Liquidations'
  ),
  ro(
    'get_top_traders',
    `Top trader addresses ranked by a chosen metric (notional, 24h/7d/30d volume, ` +
      `24h/7d/30d PnL, or 24h trade count) for one symbol or platform-wide. Returns ` +
      `paginated address rankings with an opaque cursor, optional min_notional filter, ` +
      `and page size up to 200. Use when you need to identify top traders or whales on a ` +
      `market or platform as the first step in whale research, then drill into an address ` +
      `with get_whale_context or get_agent_context; use get_leaderboard for daily ` +
      `realized PnL/volume by date and get_platform_positions for open-position ` +
      `concentration.${
        LIVE_NOTE
      } Weight 10 per call — prefer a modest limit and cursor over repeated full pages.`,
    {
      type: 'object',
      properties: {
        symbol: {
          type: 'string',
          description: 'Perp symbol: base tick (BTC) or full form; omit for platform-wide.',
        },
        sort_by: {
          type: 'string',
          enum: [
            'notional',
            'volume_24h',
            'volume_7d',
            'volume_30d',
            'pnl_24h',
            'pnl_7d',
            'pnl_30d',
            'trade_count_24h',
          ],
          description: 'Ranking metric (default notional).',
        },
        min_notional: { type: 'number', description: 'Minimum notional filter (default 0).' },
        limit: { type: 'number', description: 'Page size (default 50, max 200).' },
        cursor: {
          type: 'string',
          description:
            'Opaque pagination cursor from a previous response — pass it back unchanged.',
        },
      },
      required: [],
      additionalProperties: false,
    },
    async (args) => {
      const normalized = {
        symbol: normalizeSymbol(asString(args.symbol)) ?? null,
        sort_by: asString(args.sort_by) ?? 'notional',
        min_notional: clampInt(args.min_notional, 0, Number.MAX_SAFE_INTEGER, 0),
        limit: clampInt(args.limit, 1, 200, 50),
        cursor: asString(args.cursor) ?? null,
      };
      const data = await withCache(cacheKey('get_top_traders', normalized), LIVE_TTL_MS, () =>
        fetchEvmQuery<unknown>('topAddresses', {
          symbol: normalized.symbol ?? undefined,
          sort_by: normalized.sort_by,
          min_notional: normalized.min_notional,
          limit: normalized.limit,
          cursor: normalized.cursor ?? undefined,
        })
      );
      return jsonResult(data, QUERY_SOURCE);
    },
    'Get Top Traders'
  ),
  ro(
    'get_whale_context',
    `Whale research bundle for a single wallet address. Returns account state (collateral, ` +
      `PnL), open positions, and recent trades, optionally scoped to a broker_id or ` +
      `account_id with recent_trades_limit up to 100. Use when investigating what a ` +
      `specific large trader or address holds and has traded; start with get_top_traders to ` +
      `discover addresses or resolve_address to map a wallet/account ID, and use ` +
      `get_agent_context for a compact live account/position summary or get_events for ` +
      `detailed historical events. Weight 3.${LIVE_NOTE}`,
    {
      type: 'object',
      properties: {
        address: { type: 'string', description: 'Wallet address (EVM 0x…).' },
        broker_id: { type: 'string', description: 'Broker to scope to (optional).' },
        account_id: { type: 'string', description: 'Account ID to scope to (optional).' },
        recent_trades_limit: { type: 'number', description: 'Max trades (default 20, max 100).' },
      },
      required: ['address'],
      additionalProperties: false,
    },
    async (args) => {
      const normalized = {
        address: asString(args.address),
        broker_id: asString(args.broker_id) ?? null,
        account_id: asString(args.account_id) ?? null,
        recent_trades_limit: clampInt(args.recent_trades_limit, 1, 100, 20),
      };
      if (!normalized.address) throw new Error('address is required.');
      const data = await withCache(cacheKey('get_whale_context', normalized), LIVE_TTL_MS, () =>
        fetchEvmQuery<unknown>('whaleContext', {
          address: normalized.address,
          broker_id: normalized.broker_id ?? undefined,
          account_id: normalized.account_id ?? undefined,
          recent_trades_limit: normalized.recent_trades_limit,
        })
      );
      return jsonResult(data, QUERY_SOURCE);
    },
    'Get Whale Context'
  ),
  ro(
    'get_platform_positions',
    `Platform-wide open positions for one symbol, intended for large-position risk and ` +
      `liquidation-heatmap analysis. Returns up to 1000 positions filtered by minimum ` +
      `notional and accepts a base tick (BTC) or full symbol. Use when you need to see ` +
      `where large positions are concentrated or scan liquidation risk across traders on ` +
      `one market; for a curated leaderboard of largest positions by account/broker/symbol ` +
      `use get_positions, for recent liquidation events use get_recent_liquidations, and ` +
      `for per-address context use get_whale_context.${
        LIVE_NOTE
      } Weight 20 per call — the heaviest query on this server; the cache makes repeats free.`,
    {
      type: 'object',
      properties: {
        symbol: { type: 'string', description: 'Perp symbol: base tick (BTC) or full form.' },
        min_notional: { type: 'number', description: 'Minimum position notional (default 0).' },
      },
      required: ['symbol'],
      additionalProperties: false,
    },
    async (args) => {
      const minNotional = clampInt(args.min_notional, 0, Number.MAX_SAFE_INTEGER, 0);
      const symbolArg = asString(args.symbol);
      const data = await withCache(
        cacheKey('get_platform_positions', {
          symbol: normalizeSymbol(symbolArg) ?? null,
          min_notional: minNotional,
        }),
        LIVE_TTL_MS,
        async () => {
          const { symbol } = await resolveSymbol(symbolArg);
          return fetchEvmQuery<unknown>('platformPositions', {
            symbol,
            min_notional: String(minNotional),
            limit: 1000,
          });
        }
      );
      return jsonResult(data, QUERY_SOURCE);
    },
    'Get Platform Positions'
  ),
  ro(
    'get_insurance_fund',
    `Orderly insurance fund status and holdings. Returns the protocol's insurance fund ` +
      `balance, total value, per-symbol holdings, and status; the fund is the backstop ` +
      `capital that absorbs socialized liquidation losses. Use when you need to assess ` +
      `protocol solvency, liquidation-loss backstop capacity, or insurance fund holdings; ` +
      `for current market risk use get_market_summary or get_platform_positions, and for ` +
      `historical platform totals use get_dashboard_main.${LIVE_NOTE}`,
    { type: 'object', properties: {}, required: [], additionalProperties: false },
    async () => {
      const data = await withCache(cacheKey('get_insurance_fund', {}), LIVE_TTL_MS, () =>
        fetchEvmGet<unknown>('/v1/public/insurancefund')
      );
      return jsonResult(data, `${EVM_API_URL}/v1/public/insurancefund`);
    },
    'Get Insurance Fund'
  ),
];
