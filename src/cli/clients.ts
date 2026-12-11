import path from 'path';

export const ORDERLY_MCP_VERSION = 'latest';
export const DEFAULT_MCP_URL = 'https://mcp.orderly.network/';
export const MCP_PACKAGE = `@orderly.network/mcp-server@${ORDERLY_MCP_VERSION}`;

export type ClientName = 'claude' | 'cursor' | 'vscode' | 'codex' | 'opencode' | 'gemini';
export type Transport = 'http' | 'stdio';
export type Scope = 'global' | 'project';

export interface ClientDefinition {
  name: ClientName;
  label: string;
  /** JSON path to the server entry, for JSON-based clients. */
  jsonPath?: string[];
  /** Defaults merged into a new JSON config (for example, OpenCode's $schema). */
  jsonDefaults?: Record<string, unknown>;
  /** JSON server entry for this client and transport. */
  jsonEntry?: (transport: Transport, url: string) => Record<string, unknown>;
  /** TOML block for TOML-based clients. */
  tomlBlock?: (transport: Transport, url: string) => string;
  /** Native add command, when the client has one. */
  nativeCommand?: (transport: Transport, scope: Scope, url: string) => string[];
  /** Global config file. Return null when the client uses a native command only. */
  globalConfigPath?: (home: string, env: NodeJS.ProcessEnv) => string | null;
  /** Project config file. */
  projectConfigPath?: (cwd: string) => string | null;
  /** If true, a missing native CLI for global scope requires manual instructions. */
  manualGlobal?: boolean;
}

function stdioArgs(): string[] {
  return ['npx', MCP_PACKAGE];
}

function tomlString(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

export const CLIENTS: ClientDefinition[] = [
  {
    name: 'claude',
    label: 'Claude Code',
    jsonPath: ['mcpServers', 'orderly'],
    jsonEntry: (transport, url) =>
      transport === 'http'
        ? { type: 'http', url }
        : { type: 'stdio', command: 'npx', args: [MCP_PACKAGE] },
    nativeCommand: (transport, scope, url) => {
      const scopeFlag = scope === 'global' ? 'user' : 'project';
      return transport === 'http'
        ? ['claude', 'mcp', 'add', '--transport', 'http', '--scope', scopeFlag, 'orderly', url]
        : ['claude', 'mcp', 'add', '--scope', scopeFlag, 'orderly', ...stdioArgs()];
    },
    globalConfigPath: () => null,
    projectConfigPath: (cwd) => path.join(cwd, '.mcp.json'),
    manualGlobal: true,
  },
  {
    name: 'cursor',
    label: 'Cursor',
    jsonPath: ['mcpServers', 'orderly'],
    jsonEntry: (transport, url) =>
      transport === 'http' ? { url } : { command: 'npx', args: [MCP_PACKAGE] },
    globalConfigPath: (home) => path.join(home, '.cursor', 'mcp.json'),
    projectConfigPath: (cwd) => path.join(cwd, '.cursor', 'mcp.json'),
  },
  {
    name: 'vscode',
    label: 'VS Code (Copilot)',
    jsonPath: ['mcpServers', 'orderly'],
    jsonEntry: (transport, url) =>
      transport === 'http'
        ? { type: 'http', url }
        : { type: 'stdio', command: 'npx', args: [MCP_PACKAGE] },
    globalConfigPath: (home, env) =>
      path.join(env.COPILOT_HOME || path.join(home, '.copilot'), 'mcp-config.json'),
    projectConfigPath: (cwd) => path.join(cwd, '.mcp.json'),
  },
  {
    name: 'codex',
    label: 'Codex',
    tomlBlock: (transport, url) =>
      transport === 'http'
        ? `[mcp_servers.orderly]\nurl = "${tomlString(url)}"`
        : `[mcp_servers.orderly]\ncommand = "npx"\nargs = ["${tomlString(MCP_PACKAGE)}"]`,
    globalConfigPath: (home) => path.join(home, '.codex', 'config.toml'),
    projectConfigPath: (cwd) => path.join(cwd, '.codex', 'config.toml'),
  },
  {
    name: 'opencode',
    label: 'OpenCode',
    jsonPath: ['mcp', 'servers', 'orderly'],
    jsonDefaults: { $schema: 'https://opencode.ai/config.json' },
    jsonEntry: (transport, url) =>
      transport === 'http'
        ? { type: 'remote', url, oauth: false }
        : { type: 'local', command: ['npx', MCP_PACKAGE], enabled: true },
    nativeCommand: (transport, scope, url) => {
      const base = ['opencode', 'mcp', 'add', 'orderly'];
      const globalFlag = scope === 'global' ? ['--global'] : [];
      return transport === 'http'
        ? [...base, '--url', url, ...globalFlag]
        : [...base, ...globalFlag, '--', ...stdioArgs()];
    },
    globalConfigPath: (home, env) =>
      path.join(env.XDG_CONFIG_HOME || path.join(home, '.config'), 'opencode', 'opencode.json'),
    projectConfigPath: (cwd) => path.join(cwd, 'opencode.json'),
  },
  {
    name: 'gemini',
    label: 'Gemini CLI',
    jsonPath: ['mcpServers', 'orderly'],
    jsonEntry: (transport, url) =>
      transport === 'http' ? { httpUrl: url } : { command: 'npx', args: [MCP_PACKAGE] },
    nativeCommand: (transport, scope, url) => {
      const scopeFlag = scope === 'global' ? 'user' : 'project';
      return transport === 'http'
        ? ['gemini', 'mcp', 'add', '--scope', scopeFlag, '--transport', 'http', 'orderly', url]
        : ['gemini', 'mcp', 'add', '--scope', scopeFlag, 'orderly', ...stdioArgs()];
    },
    globalConfigPath: (home) => path.join(home, '.gemini', 'settings.json'),
    projectConfigPath: (cwd) => path.join(cwd, '.gemini', 'settings.json'),
  },
];

export function getClientDefinition(name: string): ClientDefinition | undefined {
  return CLIENTS.find((client) => client.name === name);
}

export function getConfigPath(
  client: ClientDefinition,
  scope: Scope,
  cwd: string,
  home: string,
  env: NodeJS.ProcessEnv
): string | null {
  if (scope === 'global') {
    return client.globalConfigPath?.(home, env) ?? null;
  }
  return client.projectConfigPath?.(cwd) ?? null;
}
