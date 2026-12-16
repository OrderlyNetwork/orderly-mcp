import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createMcpServer } from '../server.js';

describe('tool metadata', () => {
  let client: Client;

  beforeAll(async () => {
    const server = createMcpServer();
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await server.connect(serverTransport);
    client = new Client({ name: 'tool-metadata-test', version: '1.0.0' });
    await client.connect(clientTransport);
  });

  afterAll(async () => {
    await client.close();
  });

  it('provides server instructions during initialize', () => {
    const instructions = client.getInstructions();
    expect(typeof instructions).toBe('string');
    expect(instructions).toBeTruthy();
    expect(instructions).toContain('read-only');
    expect(instructions).toContain('hosted');
    expect(instructions).toContain('search_orderly_docs');
    expect(instructions).toContain('Trading MCP');
    expect(instructions).toContain('CLI');
    expect(instructions).toContain('skills');
    expect(instructions).toContain('testnet');
    expect(instructions).toContain('https://orderly.network/skill.md');
  });

  it('marks every tool as read-only and non-destructive', async () => {
    const { tools } = await client.listTools();

    expect(tools.length).toBeGreaterThan(0);
    for (const tool of tools) {
      expect(tool.title, tool.name).toBeTruthy();
      expect(tool.annotations, tool.name).toMatchObject({
        title: expect.any(String),
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
      });
      expect(tool.title, tool.name).toBe(tool.annotations?.title);
    }
  });

  it('marks bundled tools closed-world and live network tools open-world', async () => {
    const { tools } = await client.listTools();
    const liveToolNames = new Set([
      'get_markets',
      'get_market_detail',
      'get_symbol_info',
      'get_market_summary',
      'get_funding_comparison',
      'get_recent_liquidations',
      'get_top_traders',
      'get_whale_context',
      'get_platform_positions',
      'get_insurance_fund',
      'get_leaderboard',
      'get_positions',
      'resolve_address',
      'get_events',
      'get_account_state',
      'get_portfolio',
      'get_agent_context',
      'get_position_context',
      'get_dashboard_main',
      'get_tvl_by_chain',
      'get_funding_rates',
      'get_fund_flows_by_broker',
    ]);

    for (const tool of tools) {
      expect(tool.annotations, tool.name).toMatchObject({
        openWorldHint: liveToolNames.has(tool.name),
      });
    }
  });

  it('gives every tool a description covering more than a one-line purpose', async () => {
    const { tools } = await client.listTools();

    for (const tool of tools) {
      const description = tool.description ?? '';
      expect(description, tool.name).toBeTruthy();
      expect(description.split(/\s+/).length, tool.name).toBeGreaterThanOrEqual(40);
    }
  });

  it('exposes exactly the expected tool surface', async () => {
    const { tools } = await client.listTools();
    expect(tools.map((tool) => tool.name).sort()).toEqual([
      'explain_workflow',
      'get_account_state',
      'get_agent_context',
      'get_api_info',
      'get_component_guide',
      'get_contract_addresses',
      'get_dashboard_main',
      'get_events',
      'get_fund_flows_by_broker',
      'get_funding_comparison',
      'get_funding_rates',
      'get_indexer_api_info',
      'get_insurance_fund',
      'get_leaderboard',
      'get_market_detail',
      'get_market_summary',
      'get_markets',
      'get_orderly_one_api_info',
      'get_platform_positions',
      'get_portfolio',
      'get_position_context',
      'get_positions',
      'get_public_info_api_info',
      'get_recent_liquidations',
      'get_strategy_vault_api_info',
      'get_symbol_info',
      'get_top_traders',
      'get_tvl_by_chain',
      'get_whale_context',
      'resolve_address',
      'search_orderly_docs',
    ]);

    // Every live tool must carry a description and a valid object input schema.
    for (const tool of tools) {
      expect(tool.description, tool.name).toBeTruthy();
      expect(tool.inputSchema, tool.name).toMatchObject({ type: 'object' });
    }
  });

  it('exposes exactly the expected resource surface', async () => {
    const { resources } = await client.listResources();
    expect(resources.map((resource) => resource.uri).sort()).toEqual([
      'orderly://api/indexer',
      'orderly://api/public-info',
      'orderly://api/rest',
      'orderly://api/websocket',
      'orderly://contracts',
      'orderly://overview',
      'orderly://sdk/components',
      'orderly://sdk/hooks',
      'orderly://workflows',
    ]);
  });
});
