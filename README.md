# Orderly Network MCP Server

The read-only reference Model Context Protocol (MCP) server for Orderly Network - an omnichain perpetual futures trading infrastructure that also operates its own front-end, Orderly App. It serves bundled documentation, SDK symbols, API references, contracts, workflows, and live keyless market, account, and analytics tools from a hosted Streamable HTTP endpoint or locally over stdio. It never reads keys, signs, or places orders.

**Hosted endpoint:** `https://mcp.orderly.network/` (Streamable HTTP, no auth, no install).

## Which Orderly server should I use?

Orderly exposes four agent surfaces. This repository is the read-only **Orderly MCP server** reference layer (`@orderly.network/mcp-server`, configured in clients as `orderly`).

| You need                                                                            | Use                                                                                                                                  | Docs                                                                   |
| ----------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------- |
| Docs, SDK symbols, API reference, contracts, workflows, or live market/account data | **Orderly MCP server** (this repo; hosted at `https://mcp.orderly.network/`)                                                         | [Orderly MCP docs](https://orderly.network/docs/ai-agents/orderly-mcp) |
| Live account and trading operations from an MCP client                              | **Orderly Trading MCP** (`@orderly.network/trading-mcp`, configured as `orderly-trading`; local stdio, keys stay in the OS keychain) | [Trading MCP docs](https://orderly.network/docs/ai-agents/trading-mcp) |
| Live operations from scripts, CI, or a terminal                                     | **Agent CLI** (`orderly`)                                                                                                            | [AI agents overview](https://orderly.network/docs/ai-agents/overview)  |
| Repeatable procedures and guardrails for an agent                                   | **Agent skills**                                                                                                                     | [AI agents overview](https://orderly.network/docs/ai-agents/overview)  |

This server is read-only: it never touches an account or places an order. The Trading MCP and CLI can mutate account state - start on testnet and require explicit approval before any mainnet mutation.

New here? Follow the onboarding runbook at <https://orderly.network/skill.md>, or see the [AI agents overview](https://orderly.network/docs/ai-agents/overview) and [Orderly MCP docs](https://orderly.network/docs/ai-agents/orderly-mcp).

## Quick Start

Connect the hosted read-only MCP server with one command for your AI client:

```bash
npx @orderly.network/mcp-server init --client <client>
```

By default this configures the hosted server at `https://mcp.orderly.network/` in user/global scope. No package install and no auth are required.

**Supported clients:** `claude`, `cursor`, `vscode`, `codex`, `opencode`, `gemini`

### Examples

```bash
# OpenCode (global)
npx @orderly.network/mcp-server init --client opencode --yes

# Claude Code (user scope)
npx @orderly.network/mcp-server init --client claude --yes

# Cursor (global config)
npx @orderly.network/mcp-server init --client cursor --yes

# VS Code (Copilot global config)
npx @orderly.network/mcp-server init --client vscode --yes

# Gemini CLI
npx @orderly.network/mcp-server init --client gemini --yes

# Project-local config instead
npx @orderly.network/mcp-server init --client cursor --scope project --yes

# Local stdio server instead of the hosted endpoint
npx @orderly.network/mcp-server init --client cursor --transport stdio --yes

# Preview without writing
npx @orderly.network/mcp-server init --client cursor --dry-run

# Machine-readable result
npx @orderly.network/mcp-server init --client cursor --json

# Interactive mode (prompts for client selection)
npx @orderly.network/mcp-server init
```

The command writes the correct config for the client, merges with existing servers, and prints the next step. In non-interactive mode pass `--yes`.

**After installation:** Restart your AI client and try asking: _"Search the Orderly docs for how to place my first order."_

For the goal-driven flow that also asks what the user wants to build or trade, use the onboarding
runbook at <https://orderly.network/skill.md>.

### Gemini CLI extension

This repository is also a Gemini CLI extension: `gemini-extension.json` at the repository root connects Gemini CLI to the hosted read-only MCP server at `https://mcp.orderly.network/` and loads the context in [`GEMINI.md`](./GEMINI.md). No authentication or local install is required.

```bash
gemini extensions install https://github.com/OrderlyNetwork/orderly-mcp
```

For a manual configuration instead of the extension:

```bash
gemini mcp add --scope user --transport http orderly https://mcp.orderly.network/
```

For the local stdio fallback, remove or disable the extension's hosted server and configure the local package with `npx @orderly.network/mcp-server init --client gemini --transport stdio --yes`.

---

## What This Server Provides

This MCP server enables AI assistants to answer questions about Orderly Network and guide developers in building React components using the Orderly SDK v2.

### Features

- **Documentation Search**: Query Orderly docs for architecture, APIs, and concepts
- **SDK Patterns**: Get code examples for all v2 hooks (useOrderEntry, usePositionStream, etc.)
- **Contract Addresses**: Lookup smart contract addresses for all supported chains
- **Workflow Guides**: Step-by-step explanations of common development tasks
- **Component Guides**: Patterns for building trading UI components
- **API Reference**: REST and WebSocket endpoint documentation
- **Indexer API**: Trading metrics, account events, trades, and volume statistics
- **Live Data**: Keyless market, account, and analytics tools that query the Orderly public APIs in real time (markets, funding, liquidations, leaderboards, account state, agent/position context, platform analytics)
- **Orderly Predict**: 5-minute BTC Up/Down rounds, order rules, settlement, fees, and SDK integration (covered by documentation search)

## Installation

### Quick Install (Recommended)

Use the CLI to automatically configure your AI client:

```bash
npx @orderly.network/mcp-server init --client <client>
```

**Available clients and default global config:**

| Client      | Command             | Global config                                                       |
| ----------- | ------------------- | ------------------------------------------------------------------- |
| Claude Code | `--client claude`   | `~/.claude.json` (via `claude mcp add --scope user`)                |
| Cursor      | `--client cursor`   | `~/.cursor/mcp.json`                                                |
| VS Code     | `--client vscode`   | `~/.copilot/mcp-config.json` (`$COPILOT_HOME` overrides the folder) |
| Codex       | `--client codex`    | `~/.codex/config.toml`                                              |
| OpenCode    | `--client opencode` | `~/.config/opencode/opencode.json`                                  |
| Gemini CLI  | `--client gemini`   | `~/.gemini/settings.json`                                           |

**Options:**

| Option                      | Description                                                         |
| --------------------------- | ------------------------------------------------------------------- |
| `--transport <http\|stdio>` | Hosted Streamable HTTP (default) or local stdio                     |
| `--scope <global\|project>` | User/global (default for HTTP) or project-local (default for stdio) |
| `--url <url>`               | Override the hosted URL; default `https://mcp.orderly.network/`     |
| `--dry-run`                 | Print the change without writing it                                 |
| `--json`                    | Print a machine-readable result                                     |
| `-y, --yes`                 | Skip interactive prompts                                            |

Claude Code uses its native command when available. If the CLI is missing, global setup prints the exact command and snippet instead of editing `~/.claude.json`. OpenCode and Gemini also use their native commands when available; the JSON fallback is used otherwise.

### Manual Setup

If you prefer to configure manually or the automatic setup doesn't work for your client:

#### Prerequisites

- Node.js 24 or higher
- pnpm 12+ (via corepack)

#### Setup from Source

1. **Clone or create the project**:

```bash
cd orderly-mcp
```

2. **Install dependencies**:

```bash
pnpm install
```

3. **Build the project**:

```bash
pnpm build
```

### Hosted Server

A publicly hosted instance is available at **`https://mcp.orderly.network`**.

**Health check:**

```bash
curl https://mcp.orderly.network/health
```

**Use in MCP client config (Streamable HTTP):**

```json
{
  "mcpServers": {
    "orderly": {
      "url": "https://mcp.orderly.network/"
    }
  }
}
```

### Running the Server

The MCP server supports two modes:

#### 1. Stdio Mode (Default - for local MCP clients)

Use this for local AI assistants:

```bash
pnpm start
```

#### Manual Configuration

Use the hosted HTTP server unless the client cannot use remote MCP. Merge into the existing config; do not replace other servers.

**Claude Code** — user scope (recommended):

```bash
claude mcp add --transport http --scope user orderly https://mcp.orderly.network/
```

Or project `.mcp.json`:

```json
{
  "mcpServers": {
    "orderly": {
      "type": "http",
      "url": "https://mcp.orderly.network/"
    }
  }
}
```

**Cursor** (`~/.cursor/mcp.json` or `.cursor/mcp.json`):

```json
{
  "mcpServers": {
    "orderly": {
      "url": "https://mcp.orderly.network/"
    }
  }
}
```

**VS Code / Copilot** (`~/.copilot/mcp-config.json` or workspace `.mcp.json`; use **MCP: Add Server → HTTP** as an alternative):

```json
{
  "mcpServers": {
    "orderly": {
      "type": "http",
      "url": "https://mcp.orderly.network/"
    }
  }
}
```

**OpenCode** (`~/.config/opencode/opencode.json` or `opencode.json`):

```json
{
  "$schema": "https://opencode.ai/config.json",
  "mcp": {
    "servers": {
      "orderly": {
        "type": "remote",
        "url": "https://mcp.orderly.network/",
        "oauth": false
      }
    }
  }
}
```

**Codex** (`~/.codex/config.toml`):

```toml
[mcp_servers.orderly]
url = "https://mcp.orderly.network/"
```

**Gemini CLI** (`~/.gemini/settings.json` or `.gemini/settings.json`):

```json
{
  "mcpServers": {
    "orderly": {
      "httpUrl": "https://mcp.orderly.network/"
    }
  }
}
```

**Local stdio fallback** (any client that supports command-based MCP servers):

```json
{
  "mcpServers": {
    "orderly": {
      "command": "npx",
      "args": ["@orderly.network/mcp-server@latest"]
    }
  }
}
```

#### 2. HTTP Mode (for self-hosted deployments)

Run as an HTTP server for remote access:

```bash
pnpm start:http
```

The server will start on port 3000 (or `PORT` env var):

- MCP endpoint: `http://localhost:3000/`
- Health check: `http://localhost:3000/health`

> **Note:** A public instance is already deployed at `https://mcp.orderly.network` - see [Hosted Server](#hosted-server) above.

**Docker Deployment:**

```bash
# Build the image
docker build -t orderly-mcp .

# Run the container
docker run -p 3000:3000 orderly-mcp
```

The Docker image runs in stateless HTTP mode by default.

### Development

For development with auto-rebuild:

```bash
pnpm dev
```

### Code Quality

This project uses ESLint and Prettier for code quality:

```bash
# Run linting
pnpm lint

# Fix linting issues
pnpm lint:fix

# Format code
pnpm format

# Check formatting
pnpm format:check

# Type check
pnpm typecheck
```

## Available Tools

### 1. `search_orderly_docs`

Search Orderly documentation for specific topics, concepts, or questions.

**Parameters**:

- `query` (string, required): Search query about Orderly
- `limit` (number, optional): Maximum results (default: 5)

**Example queries**:

- "how does the vault work"
- "trading fees"
- "order types"
- "leverage calculation"

> **SDK symbols** (hooks, types, components, functions) are now surfaced inline by
> `search_orderly_docs` — see [SDK symbol search](#sdk-symbol-search) below.

### 2. `get_contract_addresses`

Get smart contract addresses for Orderly on specific chains.

**Parameters**:

- `chain` (string, required): Chain name (e.g., 'arbitrum', 'optimism', 'base')
- `contractType` (string, optional): Contract type or 'all' (default: 'all')
- `network` (string, optional): 'mainnet' or 'testnet' (default: 'mainnet')

**Supported chains**:

- EVM: ethereum, arbitrum, optimism, base, mantle, solana
- Orderly L2: orderlyL2

### 3. `explain_workflow`

Get step-by-step explanation of common development workflows.

**Parameters**:

- `workflow` (string, required): Workflow name

**Available workflows**:

- `wallet connection`: Connect wallet and create an Orderly key
- `place first order` / `limit order`: Create, track, edit, and cancel an order
- `deposit`: Approve and deposit through the Vault contract
- `withdraw`: Sign the EIP-712 withdrawal and submit it
- `set tp sl`: Create bracket take-profit/stop-loss orders

### 4. `get_api_info`

Get information about Orderly REST API or WebSocket streams.

**Parameters**:

- `type` (string, required): 'rest', 'websocket', or 'auth'
- `endpoint` (string, optional): Specific endpoint or stream name

### 5. `get_indexer_api_info`

Get information about Orderly Indexer API for trading metrics, account events, trades, and volume statistics (rankings endpoints available via endpoint search).

**Parameters**:

- `endpoint` (string, optional): Specific endpoint path or name (e.g., '/events_v2', 'daily_volume', 'ranking/positions')
- `category` (string, optional): Filter by category (e.g., 'trading_metrics', 'events::events_api', 'trades::trades_api')

**Available categories**:

- **Trading Metrics**: Daily volume, fees, perp trading data (`/daily_volume`, `/daily_trading_fee`, `/daily_orderly_perp`)
- **Events**: Account events with pagination (`/events_v2`) - trades, settlements, liquidations, transactions
- **Volume Statistics**: Account and broker volume stats (`/get_account_volume_statistic`, `/get_broker_volume_statistic`)
- **Trades**: Trade data with filters (`/trades`)

**Rankings** (no category; search by endpoint):

- Positions, PnL, trading volume, deposits/withdrawals (`/ranking/positions`, `/ranking/realized_pnl`, `/ranking/trading_volume`, `/ranking/deposit`, `/ranking/withdraw`)

**Example**:

```
# Get all indexer API endpoints
get_indexer_api_info

# Get specific endpoint details
get_indexer_api_info endpoint="/events_v2"

# Get all endpoints in a category
get_indexer_api_info category="trading_metrics"
```

### 6. `get_component_guide`

Get guidance on building React UI components using Orderly SDK.

**Parameters**:

- `component` (string, required): Component type
- `complexity` (string, optional): 'minimal', 'standard', or 'advanced' (default: 'standard')

**Available guides**: `TradingPage`, `OrderBook`, `OrderEntryWidget`, `OrderEntry`, `PositionsWidget`, `WalletConnectorWidget`.

Other components return a pointer to `search_orderly_docs` (scope `sdk`).

### 7. `get_orderly_one_api_info`

Get information about Orderly One API for DEX creation, graduation, and management.

**Parameters**:

- `endpoint` (string, optional): Specific endpoint path or name (e.g., '/dex', 'verify-tx', '/theme/modify')
- `category` (string, optional): Filter by category (e.g., 'auth', 'dex', 'graduation', 'theme', 'stats', 'leaderboard', 'admin')

**Available categories**:

- **auth**: Wallet signature-based authentication (nonce, verify, validate)
- **dex**: DEX management - create, update, delete, deploy, and manage exchanges
- **graduation**: Graduation system - upgrade from demo to full broker with fee splits
- **theme**: AI-powered theme generation and CSS customization
- **stats**: Platform-wide statistics and analytics
- **leaderboard**: DEX rankings, performance metrics, and leaderboards
- **admin**: Administrative operations for platform management

**Example**:

```
# Get overview and authentication flow
get_orderly_one_api_info

# Get all endpoints in a category
get_orderly_one_api_info category="dex"
get_orderly_one_api_info category="graduation"

# Get specific endpoint details
get_orderly_one_api_info endpoint="verify-tx"
get_orderly_one_api_info endpoint="/theme/modify"
```

### 8. Live data tools

22 read-only tools query the Orderly public APIs in real time — no auth, no API
keys. Unlike the documentation tools above, these are network-backed (open-world)
and their results carry a `provenance: live · source=… · fetched …` footer.
Identical calls are cached server-side (30s for market/live data, 300s for
analytics/historical) to respect the Public Info API's weight-based rate limits.

**Market** (Orderly EVM API): `get_markets`, `get_market_detail`, `get_symbol_info`,
`get_market_summary`, `get_funding_comparison`, `get_recent_liquidations`,
`get_top_traders`, `get_whale_context`, `get_platform_positions`, `get_insurance_fund`

**Account**: `get_leaderboard`, `get_positions`, `resolve_address`, `get_events`
(raw versioned events, 31-day window), `get_account_state`, `get_portfolio`,
plus two agent-native composites: `get_agent_context` ("what is this address
doing on Orderly right now" — account state + positions + held-symbol markets
in one weight-2 call) and `get_position_context` (single-symbol position,
orders, market snapshot, and risk summary).

**Analytics** (Orderly Data API): `get_dashboard_main`, `get_tvl_by_chain`,
`get_funding_rates`, `get_fund_flows_by_broker`

Symbol arguments accept a base tick (`BTC`) or full form (`PERP_BTC_USDC`).
Base URLs can be overridden with `ORDERLY_EVM_API_URL`,
`ORDERLY_QUERY_SERVICE_URL`, and `ORDERLY_DATA_API_URL` (defaults point at
mainnet).

## Available Resources

Access comprehensive documentation via resource URIs. All resources support fuzzy search with pagination:

**Query Parameters:**

- `search` (required) - Fuzzy search query
- `page` (optional) - Page number (default: 1)
- `limit` (optional) - Results per page, max 10 (default: 10)

**Resources:**

- `orderly://overview` - High-level protocol architecture (no search required)
- `orderly://sdk/hooks?search=orderEntry` - Search SDK hooks by name, description, or category
- `orderly://sdk/components?search=Checkbox` - Search components by name or description
- `orderly://contracts?search=arbitrum` - Search contracts by chain or name
- `orderly://workflows?search=wallet` - Search workflows by name or steps
- `orderly://api/rest?search=position` - Search REST API endpoints
- `orderly://api/websocket?search=orderbook` - Search WebSocket streams
- `orderly://api/indexer?search=events` - Search Indexer API endpoints

**Example:**

```
orderly://sdk/hooks?search=useOrderEntry&page=1&limit=5
```

## Example Usage

### Searching Documentation

```
User: "How does Orderly's vault system work?"

AI uses search_orderly_docs with query "vault system"
→ Returns explanation of cross-chain vault architecture
```

### Searching SDK Symbols

```
User: "Show me how to use useOrderEntry"

AI uses search_orderly_docs with query "useOrderEntry"
→ Returns inline SDK hook record: signature, params, returns, source path
```

### Looking Up Contracts

```
User: "What's the USDC address on Arbitrum?"

AI uses get_contract_addresses with chain "arbitrum", contractType "USDC"
→ Returns contract address
```

### Explaining Workflows

```
User: "How do I place my first order?"

AI uses explain_workflow with workflow "place first order"
→ Returns step-by-step guide
```

### Component Building Guide

```
User: "How do I build an order entry component?"

AI uses get_component_guide with component "order-entry"
→ Returns complete implementation guide
```

## Data Sources

This MCP server includes embedded data from:

1. **Orderly Documentation**: Architecture, concepts, and guides
2. **SDK Patterns**: v2 hook examples and patterns from @orderly.network/hooks
3. **DEX Examples**: Complete working components from the [example-dex](https://github.com/orderlynetwork/example-dex) repository
4. **Contract Addresses**: All deployed contracts across supported chains
5. **API Specifications**: REST and WebSocket endpoints
6. **Indexer API**: Trading metrics, account events, trades, and volume statistics
7. **Orderly One API**: DEX creation, graduation, and management API documentation
8. **Workflow Guides**: Common development task explanations
9. **Orderly Predict**: Round lifecycle, order rules, settlement, fee schedule, and SDK integration

## Project Structure

```
orderly-mcp/
├── src/
│   ├── index.ts                 # Main server entry (stdio mode)
│   ├── http-server.ts           # HTTP server entry (stateless mode)
│   ├── server.ts                # Shared MCP server logic
│   ├── tools/
│   │   ├── searchDocs.ts        # Unified doc + SDK symbol search
│   │   ├── contracts.ts         # Contract address lookup
│   │   ├── workflows.ts         # Workflow explanations
│   │   ├── apiInfo.ts           # API documentation
│   │   ├── indexerApi.ts        # Indexer API documentation
│   │   ├── componentGuides.ts   # Component building guides
│   │   ├── orderlyOneApi.ts     # Orderly One API documentation
│   │   ├── svApi.ts             # Strategy Vault API documentation
│   │   ├── publicInfoApi.ts     # Public Info API documentation
│   │   ├── liveApi.ts           # Live tools: URLs, fetchers, TTL cache
│   │   ├── liveMarket.ts        # Live market tools
│   │   ├── liveAccount.ts       # Live account + agent-context tools
│   │   ├── liveAnalytics.ts     # Live analytics tools
│   │   └── liveTools.ts         # Live tool registry
│   ├── resources/
│   │   └── index.ts             # Resource handlers
│   └── data/
│       ├── documentation.json   # Searchable documentation chunks
│       ├── sdk-symbols.json     # Type-accurate SDK symbols (hooks/types/components/functions)
│       ├── contracts.json       # Contract addresses
│       ├── workflows.json       # Workflow explanations
│       ├── api.json             # API specifications
│       ├── indexer-api.json     # Indexer API documentation
│       ├── orderly-one-api.json # Orderly One API documentation
│       ├── sv-api.json          # Strategy Vault API documentation
│       ├── public-info-api.json # Public Info API documentation
│       ├── component-guides.json # Component guides
│       └── resources/
│           └── overview.md      # Protocol overview
├── .vscode/                     # VS Code settings
│   ├── settings.json
│   └── extensions.json
├── package.json
├── tsconfig.json
├── eslint.config.mjs            # ESLint configuration
├── .prettierrc                  # Prettier configuration
├── .gitignore
├── .dockerignore                # Docker ignore rules
├── Dockerfile                   # Docker build configuration
└── README.md
```

## Updating Data

All data files in `src/data/` are auto-generated via scripts in the `scripts/` folder. **Do not edit JSON files manually** - they will be overwritten when regeneration scripts run.

### Quick Free Refresh

Refresh all OpenAPI-sourced data (no AI calls, no API keys, internet only):

```bash
pnpm update:free
```

This runs: `generate_api_from_openapi`, `generate_indexer_api`, `generate_sv_api`, `generate_contracts`, and `generate_orderly_one_api`, then builds and tests.

### Prerequisites

1. NEAR AI API key in `.env` file: `NEAR_AI_API_KEY=your_key`
2. Get API key at: https://cloud.near.ai/api-keys

### Complete Regeneration (Recommended)

Generate everything from scratch:

```bash
# 1. (Optional) Process Telegram export — 2 steps with manual review between
node scripts/clean_telegram_export.js    # 🆓 free, filter → telegram_chats_filtered/
# ...review + delete unwanted files manually...
node scripts/analyze_telegram_chats.js      # 💰 costs money → tg_analysis.json

# 2. Analyze docs → docs_analysis.json                                 💰 costs money
#    (clones OrderlyNetwork/documentation-public automatically)
node scripts/analyze_docs.js

# 3. Get type-accurate SDK symbols from npm                            🆓 free
node scripts/generate_sdk_symbols.js

# 4. Get component-building guides from SDK source                      🆓 free
node scripts/analyze_sdk.js

# 5. Generate documentation and workflows                              💰 costs money
node scripts/generate_mcp_data.js

# 6. Generate API docs from OpenAPI spec                               🆓 free
node scripts/generate_api_from_openapi.js

# 7. Generate Indexer API docs from OpenAPI spec                       🆓 free
node scripts/generate_indexer_api.js

# 8. Generate Orderly One API docs from OpenAPI spec                   🆓 free
node scripts/generate_orderly_one_api.js

# 9. Generate contract addresses                                       🆓 free
node scripts/generate_contracts.js

# 10. Build and test
pnpm build && pnpm test:run
```

### Update Only Documentation

Refresh from official docs (uses git-cloned repo as source):

```bash
# 1. Analyze docs only (clones repo automatically)                     💰 costs money
node scripts/analyze_docs.js

# 2. Generate                                                           💰 costs money
node scripts/generate_mcp_data.js

# 3. Build
pnpm build
```

### Data Files

| File                      | Source                                                   | Generation Script              |
| ------------------------- | -------------------------------------------------------- | ------------------------------ |
| **documentation.json**    | Official docs (git: documentation-public)                | `generate_mcp_data.js`         |
| **sdk-symbols.json**      | `@orderly.network/sdk-docs` npm package                  | `generate_sdk_symbols.js`      |
| **component-guides.json** | Hand-written, checked against `@orderly.network/*` 3.3.1 | —                              |
| **workflows.json**        | Official docs (git: documentation-public)                | `generate_mcp_data.js`         |
| **api.json**              | OpenAPI spec                                             | `generate_api_from_openapi.js` |
| **indexer-api.json**      | Indexer API OpenAPI spec                                 | `generate_indexer_api.js`      |
| **orderly-one-api.json**  | Orderly One OpenAPI spec                                 | `generate_orderly_one_api.js`  |
| **sv-api.json**           | Strategy Vault OpenAPI spec                              | `generate_sv_api.js`           |
| **public-info-api.json**  | Public Info API MDX docs                                 | `generate_public_info_api.js`  |
| **contracts.json**        | Official docs (Git: documentation-public)                | `generate_contracts.js`        |

## Contributing

To add new content, you need to update the source data and regenerate:

1. **New Documentation**: Update `documentation-public` repo (or Telegram exports), then run generation scripts
2. **New SDK Pattern**: The SDK is auto-parsed from GitHub - patterns appear automatically when SDK updates
3. **New DEX Examples**: Clone the [example-dex](https://github.com/orderlynetwork/example-dex) repo and run the analysis scripts
4. **New Chain**: Update source documentation, then regenerate
5. **New Workflow**: Add to source docs or Telegram chats, then regenerate

## License

MIT

## Support

- Orderly Documentation: https://orderly.network/docs
- SDK Repository: https://github.com/OrderlyNetwork/js-sdk
- Orderly Discord: https://discord.gg/OrderlyNetwork
