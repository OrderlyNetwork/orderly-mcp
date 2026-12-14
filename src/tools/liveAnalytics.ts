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
    `Daily platform totals for Orderly: taker/cumulative volume, revenue (fees), TVL, ` +
      `deposits/withdrawals, new accounts/addresses, and active builders, as a historical ` +
      `time series. For a live snapshot use get_market_summary. Returns rows newest-last ` +
      `over the trailing \`days\` window.${ANALYTICS_NOTE}`,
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
    'Platform Daily Totals'
  ),
  ro(
    'get_tvl_by_chain',
    `Total Value Locked broken down by chain, plus a total row. Returns newest snapshot ` +
      `rows with per-chain TVL; use for questions about how protocol TVL is distributed ` +
      `across chains.${ANALYTICS_NOTE}`,
    { type: 'object', properties: {}, required: [], additionalProperties: false },
    async () => {
      const path = '/orderly/api/v1/dashboard/orderly/tvl-by-chain';
      const data = await withCache(cacheKey('get_tvl_by_chain', {}), ANALYTICS_TTL_MS, () =>
        fetchDataApi<RowsPayload>(path)
      );
      return jsonResult(data.rows, `${DATA_API_URL}${path}`);
    },
    'TVL by Chain'
  ),
  ro(
    'get_funding_rates',
    `8-hour funding rates for every perpetual symbol, from a trailing start date, as a ` +
      `historical time series. For cross-exchange funding comparisons use ` +
      `get_funding_comparison.${ANALYTICS_NOTE}`,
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
    'Funding Rates'
  ),
  ro(
    'get_fund_flows_by_broker',
    `Daily deposits, withdrawals, and net fund flow per broker (builder). Net flow is ` +
      `deposits minus withdrawals; useful for tracking capital rotation between Orderly ` +
      `brokers over time.${ANALYTICS_NOTE}`,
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
    'Fund Flows by Builder'
  ),
];
