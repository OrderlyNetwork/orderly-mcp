import { readFileSync } from 'fs';
import { describe, expect, it } from 'vitest';

interface GeminiExtensionManifest {
  name: string;
  version: string;
  description: string;
  contextFileName?: string;
  mcpServers: Record<
    string,
    {
      httpUrl?: string;
      url?: string;
      command?: string;
      headers?: Record<string, string>;
      description?: string;
      timeout?: number;
    }
  >;
}

const manifest = JSON.parse(
  readFileSync(new URL('../../gemini-extension.json', import.meta.url), 'utf8')
) as GeminiExtensionManifest;
const context = readFileSync(new URL('../../GEMINI.md', import.meta.url), 'utf8');

describe('Gemini CLI extension', () => {
  it('uses a valid extension name and semver version', () => {
    expect(manifest.name).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
    expect(manifest.version).toMatch(/^\d+\.\d+\.\d+$/);
    expect(manifest.description.trim().length).toBeGreaterThan(20);
  });

  it('connects only the hosted read-only Orderly MCP server', () => {
    expect(Object.keys(manifest.mcpServers)).toStrictEqual(['orderly']);
    const server = manifest.mcpServers.orderly;
    expect(server?.httpUrl).toBe('https://mcp.orderly.network/');
    expect(server?.description).toContain('read-only');
    expect(server?.timeout).toBeGreaterThan(0);
    expect(server?.url).toBeUndefined();
    expect(server?.command).toBeUndefined();
    expect(server?.headers).toBeUndefined();
  });

  it('ships its context file with the read-only and live-trading guardrails', () => {
    expect(manifest.contextFileName).toBe('GEMINI.md');
    expect(context).toContain('https://mcp.orderly.network/');
    expect(context).toContain('search_orderly_docs');
    expect(context).toContain('read-only');
    expect(context).toContain('Trading MCP');
    expect(context).toContain('testnet');
  });
});
