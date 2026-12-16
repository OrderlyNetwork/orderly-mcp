// Live analytics tools ported from the dashboard WebMCP data-tool catalogue
// (Orderly Data API only — no third-party sources). Daily/historical aggregates,
// so they carry the longer 300s cache TTL.

import {
  ANALYTICS_TTL_MS,
  cacheKey,
  clampInt,
  DATA_API_URL,
  dateRangeQuery,
  fetchDataApi,
  jsonResult,
  ro,
  startDateDaysAgo,
  withCache,
} from './liveApi.js';

const ANALYTICS_NOTE =
  ' Read-only live call to the Orderly Data API (no auth); identical calls are cached server-side for 5 minutes.';

interface RowsPayload {
  rows?: unknown[];
}

export const analyticsLiveTools = [
  ro(
    'get_dashboard_main',
    `Daily platform totals for Orderly as a historical time series over the trailing ` +
      `\`days\` window (default 90, max 730): taker/cumulative volume, revenue (fees), ` +
      `TVL, deposits/withdrawals, new accounts/addresses, and active builders. Returns ` +
      `rows newest-last. Use when you need historical protocol growth, volume/revenue ` +
      `trends, TVL history, or builder activity; for a current live snapshot use ` +
      `get_market_summary, for chain-level TVL breakdown use get_tvl_by_chain, and for ` +
      `broker-level fund flow use get_fund_flows_by_broker.${ANALYTICS_NOTE}`,
    {
      type: 'object',
      properties: {
        days: { type: 'number', description: 'Trailing days (default 90, max 730).' },
      },
      required: [],
      additionalProperties: false,
    },
    async (args) => {
      const days = clampInt(args.days, 1, 730, 90);
      const path = `/orderly/api/v1/dashboard/orderly/main?${dateRangeQuery(days)}`;
      const data = await withCache(cacheKey('get_dashboard_main', { days }), ANALYTICS_TTL_MS, () =>
        fetchDataApi<RowsPayload>(path)
      );
      return jsonResult(data.rows, `${DATA_API_URL}${path}`);
    },
    'Get Platform Daily Totals'
  ),
  ro(
    'get_tvl_by_chain',
    `Total Value Locked broken down by chain, plus a total row. Returns newest snapshot ` +
      `rows with per-chain TVL. Use when you need to answer how Orderly protocol TVL is ` +
      `distributed across chains or track chain-level capital concentration; for ` +
      `historical platform-wide TVL and volume trends use get_dashboard_main, for ` +
      `per-broker deposits/withdrawals use get_fund_flows_by_broker, and for live market ` +
      `totals use get_market_summary.${ANALYTICS_NOTE}`,
    { type: 'object', properties: {}, required: [], additionalProperties: false },
    async () => {
      const path = '/orderly/api/v1/dashboard/orderly/tvl-by-chain';
      const data = await withCache(cacheKey('get_tvl_by_chain', {}), ANALYTICS_TTL_MS, () =>
        fetchDataApi<RowsPayload>(path)
      );
      return jsonResult(data.rows, `${DATA_API_URL}${path}`);
    },
    'Get TVL by Chain'
  ),
  ro(
    'get_funding_rates',
    `8-hour funding rates for every Orderly perpetual symbol, from a trailing start date, ` +
      `as a historical time series. Returns historical funding-rate rows over the requested ` +
      `trailing days window (default 30, max 730). Use when you need funding-rate history ` +
      `or trends for Orderly markets; for cross-exchange funding comparisons use ` +
      `get_funding_comparison, for current per-market funding rows use get_market_summary ` +
      `or get_market_detail, and for volume/fee history use get_dashboard_main.${ANALYTICS_NOTE}`,
    {
      type: 'object',
      properties: {
        days: { type: 'number', description: 'Trailing days for the start date (default 30).' },
      },
      required: [],
      additionalProperties: false,
    },
    async (args) => {
      const days = clampInt(args.days, 1, 730, 30);
      const path = `/orderly/api/v1/dashboard/orderly/funding-rates?start_date=${startDateDaysAgo(days)}`;
      const data = await withCache(cacheKey('get_funding_rates', { days }), ANALYTICS_TTL_MS, () =>
        fetchDataApi<RowsPayload>(path)
      );
      return jsonResult(data.rows, `${DATA_API_URL}${path}`);
    },
    'Get Funding Rate History'
  ),
  ro(
    'get_fund_flows_by_broker',
    `Daily deposits, withdrawals, and net fund flow per broker (builder) over the trailing ` +
      `\`days\` window (default 30, max 730). Returns rows of daily broker flows where net ` +
      `flow is deposits minus withdrawals. Use when you need to track capital rotation ` +
      `between Orderly brokers, compare builder inflow/outflow, or analyze ` +
      `deposits/withdrawals over time; for chain-level TVL use get_tvl_by_chain, for ` +
      `platform-wide historical totals use get_dashboard_main, and for broker volume/PnL ` +
      `rankings use get_leaderboard.${ANALYTICS_NOTE}`,
    {
      type: 'object',
      properties: {
        days: { type: 'number', description: 'Trailing days (default 30, max 730).' },
      },
      required: [],
      additionalProperties: false,
    },
    async (args) => {
      const days = clampInt(args.days, 1, 730, 30);
      const path = `/orderly/api/v1/dashboard/fund-flows/by-broker?${dateRangeQuery(days)}`;
      const data = await withCache(
        cacheKey('get_fund_flows_by_broker', { days }),
        ANALYTICS_TTL_MS,
        () => fetchDataApi<RowsPayload>(path)
      );
      return jsonResult(data.rows, `${DATA_API_URL}${path}`);
    },
    'Get Fund Flows by Broker'
  ),
];
