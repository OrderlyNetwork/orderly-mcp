// MCP discovery document served at GET /.well-known/mcp, following the
// emerging Prisma-style convention for advertising an MCP endpoint.

const MCP_URL = 'https://mcp.orderly.network/';

export interface McpDiscoveryServerEntry {
  name: string;
  url: string;
  transport: string;
  authentication: string;
}

export interface McpDiscoveryDocument {
  version: string;
  transport: string;
  url: string;
  servers: McpDiscoveryServerEntry[];
}

export function buildMcpDiscoveryDocument(): McpDiscoveryDocument {
  return {
    version: '1.0.0',
    transport: 'http',
    url: MCP_URL,
    servers: [
      {
        name: 'orderly',
        url: MCP_URL,
        transport: 'http',
        authentication: 'none',
      },
    ],
  };
}
