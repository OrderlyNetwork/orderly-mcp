// Live account tools ported from the dashboard WebMCP account catalogue, plus two
// agent-native tools (get_agent_context / get_position_context) built directly on
// the Public Info API's composite query types. All read-only, no auth.

import {
  ANALYTICS_TTL_MS,
  asString,
  cacheKey,
  clampInt,
  dateRangeQuery,
  EVM_API_URL,
  fetchEvmGet,
  fetchEvmQuery,
  fetchEventsV2,
  fetchQueryGet,
  jsonResult,
  LIVE_TTL_MS,
  normalizeSymbol,
  QUERY_SERVICE_URL,
  ro,
  withCache,
} from './liveApi.js';

const LIVE_NOTE =
  ' Read-only live call to the Orderly public API (no auth); identical calls are cached server-side.';

const QUERY_SOURCE = `${EVM_API_URL}/v1/public/query`;

// /events_v2 caps a single query at a 31-day window; wider ranges are clamped
// (the from_time is moved forward), matching the dashboard's behaviour.
const MAX_TIME_RANGE_SECONDS = 31 * 24 * 3600;

interface AccountRow {
  account_id: string;
  broker_id: string;
  user_id?: number;
  chain_type?: string;
  user_type?: string;
}

interface AddressLbStats {
  account_id: string;
  perp_volume?: number;
  realized_pnl?: number;
}

export const accountLiveTools = [
  ro(
    'get_leaderboard',
    `Daily trading leaderboard over a required date range (YYYY-MM-DD). Returns realized ` +
      `PnL and perp volume per trader with pagination (page/size), optional broker_id and ` +
      `address filters, sort order, and aggregation by address, address_per_builder, date, ` +
      `or account. Use when you need ranked trader performance, daily PnL/volume ` +
      `comparisons, or history for a specific address; for live current open-position ` +
      `rankings use get_positions, for whale-style address rankings across metrics use ` +
      `get_top_traders, and for historical event detail use get_events.${LIVE_NOTE}`,
    {
      type: 'object',
      properties: {
        start_date: { type: 'string', description: 'Inclusive start, YYYY-MM-DD.' },
        end_date: { type: 'string', description: 'Inclusive end, YYYY-MM-DD.' },
        page: { type: 'number', description: '1-based page (default 1).' },
        size: { type: 'number', description: 'Page size (default 20, max 100).' },
        sort: {
          type: 'string',
          enum: [
            'ascending_realized_pnl',
            'descending_realized_pnl',
            'ascending_perp_volume',
            'descending_perp_volume',
          ],
          description: 'Default descending_realized_pnl.',
        },
        broker_id: { type: 'string' },
        address: { type: 'string', description: 'Filter to a wallet address.' },
        aggregateBy: {
          type: 'string',
          enum: ['address', 'address_per_builder', 'date', 'account'],
        },
      },
      required: ['start_date', 'end_date'],
      additionalProperties: false,
    },
    async (args) => {
      const startDate = asString(args.start_date);
      const endDate = asString(args.end_date);
      if (!startDate || !endDate) {
        throw new Error('start_date and end_date are required (YYYY-MM-DD).');
      }
      const sp = new URLSearchParams();
      sp.set('start_date', startDate);
      sp.set('end_date', endDate);
      const page = clampInt(args.page, 1, 10000, 1);
      if (args.page !== undefined) sp.set('page', String(page));
      const size = clampInt(args.size, 1, 100, 20);
      if (args.size !== undefined) sp.set('size', String(size));
      const sort = asString(args.sort);
      if (sort) sp.set('sort', sort);
      const brokerId = asString(args.broker_id);
      if (brokerId) sp.set('broker_id', brokerId);
      const address = asString(args.address);
      if (address) sp.set('address', address);
      const aggregateBy = asString(args.aggregateBy);
      if (aggregateBy) sp.set('aggregateBy', aggregateBy);
      const path = `/v1/broker/leaderboard/daily?${sp.toString()}`;
      const data = await withCache(
        cacheKey('get_leaderboard', Object.fromEntries(sp.entries())),
        ANALYTICS_TTL_MS,
        () => fetchEvmGet<unknown>(path)
      );
      return jsonResult(data, `${EVM_API_URL}${path}`);
    },
    'Get Trading Leaderboard'
  ),
  ro(
    'get_positions',
    `Open-positions leaderboard: largest open positions by notional, optionally filtered by ` +
      `account_id, broker_id, or symbol. Returns paginated position rows (offset/limit up to ` +
      `500, sortable ASC/DESC) for scanning the biggest risk concentrations on the platform. ` +
      `Accepts a base tick (BTC) or full symbol (PERP_BTC_USDC). Use when you need a ` +
      `leaderboard of largest current positions or to inspect a broker/account's visible ` +
      `open positions; for all platform positions on one symbol for heatmaps use ` +
      `get_platform_positions, for a single address's full live snapshot use ` +
      `get_agent_context, and for historical daily rankings use get_leaderboard.${LIVE_NOTE}`,
    {
      type: 'object',
      properties: {
        account_id: { type: 'string' },
        broker_id: { type: 'string' },
        symbol: {
          type: 'string',
          description: 'Perp symbol: base tick (BTC) or full form (PERP_BTC_USDC).',
        },
        offset: { type: 'number', description: 'Pagination offset (default 0).' },
        limit: { type: 'number', description: 'Page size (default 50, max 500).' },
        order_by: { type: 'string', enum: ['ASC', 'DESC'], description: 'Default DESC.' },
      },
      required: [],
      additionalProperties: false,
    },
    async (args) => {
      const sp = new URLSearchParams();
      const accountId = asString(args.account_id);
      if (accountId) sp.set('account_id', accountId);
      const brokerId = asString(args.broker_id);
      if (brokerId) sp.set('broker_id', brokerId);
      const symbol = normalizeSymbol(asString(args.symbol));
      if (symbol) sp.set('symbol', symbol);
      if (args.offset !== undefined) sp.set('offset', String(clampInt(args.offset, 0, 1e9, 0)));
      if (args.limit !== undefined) sp.set('limit', String(clampInt(args.limit, 1, 500, 50)));
      const orderBy = asString(args.order_by);
      if (orderBy) sp.set('order_by', orderBy);
      const path = `/ranking/positions?${sp.toString()}`;
      const data = await withCache(
        cacheKey('get_positions', Object.fromEntries(sp.entries())),
        LIVE_TTL_MS,
        () => fetchQueryGet<unknown>(path)
      );
      return jsonResult(data, `${QUERY_SERVICE_URL}${path}`);
    },
    'Get Open Positions'
  ),
  ro(
    'resolve_address',
    'Resolve a wallet address or Orderly account ID into its broker/account pairs. Accepts ' +
      'an EVM address (0x + 40 hex), a Solana address (43-44 base58 chars), or an account ID ' +
      '(0x + 64 hex) and returns an array of {broker_id, account_id, …} pairs for the ' +
      'identity. For address queries (not account IDs) each account is enriched with 90-day ' +
      'perp_volume and realized_pnl, sorted by volume descending. Use as the first step of ' +
      'any address/explorer flow to map a wallet to account IDs before get_events, ' +
      'get_account_state, get_portfolio, or get_agent_context. Read-only live call to the ' +
      'Orderly public API (no auth); identical calls are cached server-side.',
    {
      type: 'object',
      properties: {
        address: {
          type: 'string',
          description: 'EVM address, Solana address, or Orderly account ID.',
        },
      },
      required: ['address'],
      additionalProperties: false,
    },
    async (args) => {
      const q = asString(args.address) ?? '';
      const isEvm = /^0x[0-9a-fA-F]{40}$/.test(q);
      const isSol = /^[0-9a-zA-Z]{43,44}$/.test(q);
      const isAccountId = /^0x[0-9a-fA-F]{64}$/.test(q);
      if (isAccountId) {
        // Same array shape as the address branches: a single-element array.
        const data = await withCache(
          cacheKey('resolve_address', { address: q }),
          ANALYTICS_TTL_MS,
          async () => {
            const acct = await fetchEvmGet<AccountRow | null>(
              `/v1/public/account?account_id=${encodeURIComponent(q)}`
            );
            return acct ? [acct] : [];
          }
        );
        return jsonResult(data, `${EVM_API_URL}/v1/public/account?account_id=${q}`);
      }
      if (isEvm || isSol) {
        const accountsQuery = new URLSearchParams({ address: q });
        if (isSol) accountsQuery.set('chain_type', 'SOL');
        const accountsPath = `/v1/get_all_accounts?${accountsQuery.toString()}`;
        const data = await withCache(
          cacheKey('resolve_address', { address: q }),
          ANALYTICS_TTL_MS,
          async () => {
            const res = await fetchEvmGet<{ rows?: AccountRow[] }>(accountsPath);
            const accounts = res.rows ?? [];
            try {
              // Enrichment is best-effort: a leaderboard failure must not hide the
              // account list, so degrade silently to the unenriched rows.
              const lb = await fetchEvmGet<{ rows?: AddressLbStats[] }>(
                `/v1/broker/leaderboard/daily?${dateRangeQuery(89)}&page=1&sort=descending_perp_volume&address=${encodeURIComponent(q)}&aggregateBy=account`
              );
              const byId = new Map((lb.rows ?? []).map((r) => [r.account_id, r] as const));
              const enriched = accounts.map((a) => {
                const s = byId.get(a.account_id);
                return { ...a, perp_volume: s?.perp_volume, realized_pnl: s?.realized_pnl };
              });
              enriched.sort((a, b) => (b.perp_volume ?? 0) - (a.perp_volume ?? 0));
              return enriched;
            } catch {
              return accounts;
            }
          }
        );
        return jsonResult(data, `${EVM_API_URL}${accountsPath}`);
      }
      throw new Error(
        'Unrecognized identifier: provide an EVM address (0x+40 hex), Solana address ' +
          '(43-44 base58), or account ID (0x+64 hex).'
      );
    },
    'Resolve Address'
  ),
  ro(
    'get_events',
    'Historical trading events for an Orderly account: trades, settlements, liquidations, ' +
      'ADLs, and margin transfers. Time range is capped at 31 days (wider ranges are ' +
      'clamped); omit both times for the most recent page. Returns the RAW events payload — ' +
      '{ events, trading_event_next_cursor, page_size_limit, trades_count } — with versioned ' +
      'event variants (v1/v2/v3 shapes for liquidations, settlements, ADLs, margin ' +
      'transfers) exactly as the API returns them, without flattening. Pass ' +
      'trading_event_next_cursor back as the cursor param to fetch the next page. Use when ' +
      'you need detailed transaction/event history for an account; resolve an address to ' +
      'account_id first with resolve_address, and use get_agent_context or get_account_state ' +
      'for current positions and collateral. Read-only live call to the Orderly public API ' +
      '(no auth); identical calls are cached server-side.',
    {
      type: 'object',
      properties: {
        account_id: { type: 'string', description: 'Orderly account ID (0x + 64 hex).' },
        event_type: {
          type: 'string',
          enum: ['TRANSACTION', 'PERPTRADE', 'SETTLEMENT', 'LIQUIDATION', 'ADL', 'MARGINTRANSFER'],
        },
        from_time: { type: 'number', description: 'Inclusive start, Unix seconds.' },
        to_time: { type: 'number', description: 'Inclusive end, Unix seconds.' },
        cursor: {
          type: 'object',
          additionalProperties: true,
          description:
            'Opaque pagination cursor (the trading_event_next_cursor value from a prior ' +
            'response). Do not construct this object yourself — only pass back the cursor ' +
            'you received.',
        },
      },
      required: ['account_id'],
      additionalProperties: false,
    },
    async (args) => {
      const accountId = asString(args.account_id);
      if (!accountId) {
        throw new Error('account_id is required (0x + 64 hex).');
      }
      const requestBody: Record<string, unknown> = { account_id: accountId };
      const eventType = asString(args.event_type);
      if (eventType) requestBody.event_type = eventType;
      const fromTime = typeof args.from_time === 'number' ? Math.trunc(args.from_time) : undefined;
      const toTime = typeof args.to_time === 'number' ? Math.trunc(args.to_time) : undefined;
      if (fromTime !== undefined) requestBody.from_time = fromTime;
      if (toTime !== undefined) requestBody.to_time = toTime;
      if (
        fromTime !== undefined &&
        toTime !== undefined &&
        toTime - fromTime > MAX_TIME_RANGE_SECONDS
      ) {
        requestBody.from_time = toTime - MAX_TIME_RANGE_SECONDS;
      }
      if (args.cursor && typeof args.cursor === 'object') {
        requestBody.trading_event_next_cursor = args.cursor;
      }
      const data = await withCache(cacheKey('get_events', requestBody), ANALYTICS_TTL_MS, () =>
        fetchEventsV2<unknown>(requestBody)
      );
      return jsonResult(data, `${QUERY_SERVICE_URL}/events_v2`);
    },
    'Get Account Events'
  ),
  ro(
    'get_account_state',
    `Account snapshot for an address: returns collateral, margin ratios, 24h PnL, and all ` +
      `OPEN positions (qty, notional, entry/mark price, leverage, est. liquidation price). ` +
      `Only returns positions with a non-zero holding; optionally scope by broker_id or ` +
      `account_id. Use when you need a wallet's current margin health, collateral, or ` +
      `open-position exposure; for a cheaper one-call bundle including held-symbol market ` +
      `summaries use get_agent_context, for one symbol's position plus open orders use ` +
      `get_position_context, and for historical equity curve use get_portfolio. Weight 5.${
        LIVE_NOTE
      }`,
    {
      type: 'object',
      properties: {
        address: { type: 'string', description: 'Wallet address (EVM 0x…).' },
        broker_id: { type: 'string' },
        account_id: { type: 'string' },
      },
      required: ['address'],
      additionalProperties: false,
    },
    async (args) => {
      const normalized = {
        address: asString(args.address),
        broker_id: asString(args.broker_id) ?? null,
        account_id: asString(args.account_id) ?? null,
      };
      if (!normalized.address) throw new Error('address is required.');
      const data = await withCache(cacheKey('get_account_state', normalized), LIVE_TTL_MS, () =>
        fetchEvmQuery<unknown>('accountState', {
          address: normalized.address,
          broker_id: normalized.broker_id ?? undefined,
          account_id: normalized.account_id ?? undefined,
        })
      );
      return jsonResult(data, QUERY_SOURCE);
    },
    'Get Account State'
  ),
  ro(
    'get_portfolio',
    `Daily account-value time series with cumulative PnL (equity curve) for an address, up ` +
      `to 365 UTC-day-aligned snapshots. Returns the account's value and cumulative PnL ` +
      `history; supports start_time/end_time Unix seconds, limit (default 90, max 365), and ` +
      `optional broker_id/account_id scoping. Use when you need historical performance, ` +
      `equity curve, or drawdown analysis for a wallet; pair with resolve_address to map a ` +
      `wallet to account IDs, use get_account_state for the current snapshot, and use ` +
      `get_events for individual trades and settlements. Weight 5.${LIVE_NOTE}`,
    {
      type: 'object',
      properties: {
        address: { type: 'string', description: 'Wallet address (EVM 0x…).' },
        broker_id: { type: 'string' },
        account_id: { type: 'string' },
        start_time: { type: 'number', description: 'Inclusive start, Unix seconds.' },
        end_time: { type: 'number', description: 'Inclusive end, Unix seconds.' },
        limit: { type: 'number', description: 'Max snapshots (default 90, max 365).' },
      },
      required: ['address'],
      additionalProperties: false,
    },
    async (args) => {
      const normalized = {
        address: asString(args.address),
        broker_id: asString(args.broker_id) ?? null,
        account_id: asString(args.account_id) ?? null,
        start_time: typeof args.start_time === 'number' ? args.start_time : null,
        end_time: typeof args.end_time === 'number' ? args.end_time : null,
        limit: clampInt(args.limit, 1, 365, 90),
      };
      if (!normalized.address) throw new Error('address is required.');
      const data = await withCache(cacheKey('get_portfolio', normalized), ANALYTICS_TTL_MS, () =>
        fetchEvmQuery<unknown>('portfolio', {
          address: normalized.address,
          broker_id: normalized.broker_id ?? undefined,
          account_id: normalized.account_id ?? undefined,
          interval: '1d',
          start_time: normalized.start_time ?? undefined,
          end_time: normalized.end_time ?? undefined,
          limit: normalized.limit,
        })
      );
      return jsonResult(data, QUERY_SOURCE);
    },
    'Get Portfolio'
  ),
  ro(
    'get_agent_context',
    `Answer "what is this address doing on Orderly right now?" in one weight-2 call. ` +
      `Returns the account snapshot (account value, total/free collateral, margin ratio, ` +
      `24h PnL, open-order count), every open position (qty, notional, entry/mark price, ` +
      `leverage, est. liquidation price), and a market-summary row for each symbol the ` +
      `account holds (including 24h change percent); markets[] only includes symbols ` +
      `actually held — not the whole universe. When account_id is omitted the API picks the ` +
      `primary account (largest account value, main-account tiebreaker); scope with ` +
      `broker_id/account_id for sub-accounts. Use as the default first call for a wallet's ` +
      `live trading state because it is cheaper than calling accountState + openOrders + ` +
      `marketSummary separately; for one-symbol detail use get_position_context, for full ` +
      `history/events use get_portfolio or get_events, and for whale research use ` +
      `get_whale_context.${LIVE_NOTE}`,
    {
      type: 'object',
      properties: {
        address: { type: 'string', description: 'Wallet address (EVM 0x…).' },
        broker_id: { type: 'string', description: 'Broker to scope to (optional).' },
        account_id: { type: 'string', description: 'Account ID to scope to (optional).' },
      },
      required: ['address'],
      additionalProperties: false,
    },
    async (args) => {
      const normalized = {
        address: asString(args.address),
        broker_id: asString(args.broker_id) ?? null,
        account_id: asString(args.account_id) ?? null,
      };
      if (!normalized.address) throw new Error('address is required.');
      const data = await withCache(cacheKey('get_agent_context', normalized), LIVE_TTL_MS, () =>
        fetchEvmQuery<unknown>('agentContext', {
          address: normalized.address,
          broker_id: normalized.broker_id ?? undefined,
          account_id: normalized.account_id ?? undefined,
        })
      );
      return jsonResult(data, QUERY_SOURCE);
    },
    'Get Agent Context'
  ),
  ro(
    'get_position_context',
    `Single-symbol view of what an address is doing on one market, in one weight-2 call. ` +
      `Returns the matching open position (if any), open orders for that symbol, a market ` +
      `snapshot (mark/index price, 24h stats, funding), and an account risk summary ` +
      `(collateral, margin ratios). Accepts a base tick (BTC) or full symbol ` +
      `(PERP_BTC_USDC); optional broker_id/account_id scope the account — when account_id ` +
      `is omitted the API picks the primary account. Use when you need to inspect or ` +
      `explain one market position and its open orders without several calls; it is cheaper ` +
      `than calling accountState + openOrders + marketSummary separately. For every held ` +
      `symbol at once use get_agent_context; for the symbol's orderbook or candles use ` +
      `get_market_detail.${LIVE_NOTE}`,
    {
      type: 'object',
      properties: {
        address: { type: 'string', description: 'Wallet address (EVM 0x…).' },
        symbol: {
          type: 'string',
          description: 'Perp symbol: base tick (BTC) or full form (PERP_BTC_USDC).',
        },
        broker_id: { type: 'string', description: 'Broker to scope to (optional).' },
        account_id: { type: 'string', description: 'Account ID to scope to (optional).' },
      },
      required: ['address', 'symbol'],
      additionalProperties: false,
    },
    async (args) => {
      const normalized = {
        address: asString(args.address),
        symbol: normalizeSymbol(asString(args.symbol)) ?? null,
        broker_id: asString(args.broker_id) ?? null,
        account_id: asString(args.account_id) ?? null,
      };
      if (!normalized.address) throw new Error('address is required.');
      if (!normalized.symbol) throw new Error('symbol is required.');
      const data = await withCache(cacheKey('get_position_context', normalized), LIVE_TTL_MS, () =>
        fetchEvmQuery<unknown>('positionContext', {
          address: normalized.address,
          symbol: normalized.symbol,
          broker_id: normalized.broker_id ?? undefined,
          account_id: normalized.account_id ?? undefined,
        })
      );
      return jsonResult(data, QUERY_SOURCE);
    },
    'Get Position Context'
  ),
];
