# Orderly Network

This extension connects Gemini CLI to Orderly Network's hosted read-only MCP server at https://mcp.orderly.network/ over Streamable HTTP. No API key or authentication is required.

## Using the Orderly tools

- Use `search_orderly_docs` for open-ended questions about Orderly documentation, REST and WebSocket APIs, SDK symbols and hooks, contract addresses, workflows, Orderly One, Strategy Vault, Orderly Predict, and the Public Info API. Prefer it over answering from memory.
- Use the dedicated Orderly tools for known lookups: contract addresses, workflows, API info, Indexer API, component guides, Orderly One API, Strategy Vault API, and Public Info API.
- Use the live read-only tools for current market, account, and analytics data: markets, funding, liquidations, leaderboards, positions, account state, portfolio history, TVL, and platform analytics. Results include a provenance footer with the source and fetch time.
- When an answer uses Orderly data, cite the documentation URL or tool result it came from.

This server is read-only. It never reads private keys or wallet credentials, signs requests, or places orders.

## Live trading is separate

For live account or trading operations, use the opt-in Orderly Trading MCP (`@orderly.network/trading-mcp`, stdio only) with the `orderly` CLI. Keys stay in the OS keychain. Start read-only on testnet and get explicit user approval before any mainnet order, withdrawal, leverage change, or key operation.

## References

- AI agents overview: https://orderly.network/docs/ai-agents/overview
- Orderly MCP docs: https://orderly.network/docs/ai-agents/orderly-mcp
- Onboarding runbook: https://orderly.network/skill.md
- Live market dashboard: https://dashboard.orderly.network/markets
