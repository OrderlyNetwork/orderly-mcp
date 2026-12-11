import { mkdir, mkdtemp, readFile, rm, writeFile } from 'fs/promises';
import { tmpdir } from 'os';
import path from 'path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { applySetup, setJsonEntry, upsertTomlBlock, type SetupOptions } from '../cli/setup.js';

let root: string;

beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'orderly-mcp-setup-'));
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

function options(overrides: Partial<SetupOptions> = {}): SetupOptions {
  return {
    client: 'cursor',
    transport: 'http',
    scope: 'project',
    url: 'https://mcp.orderly.network/',
    cwd: root,
    home: root,
    env: {},
    skipNative: true,
    ...overrides,
  };
}

describe('setJsonEntry', () => {
  it('preserves other servers and replaces only the orderly entry', () => {
    const existing = {
      mcpServers: {
        other: { url: 'https://other.example/mcp' },
        orderly: { url: 'https://old.example/mcp' },
      },
    };

    const { config, changed } = setJsonEntry(existing, ['mcpServers', 'orderly'], {
      url: 'https://mcp.orderly.network/',
    });

    expect(changed).toBe(true);
    expect(config.mcpServers).toMatchObject({
      other: { url: 'https://other.example/mcp' },
      orderly: { url: 'https://mcp.orderly.network/' },
    });
  });
});

describe('upsertTomlBlock', () => {
  it('preserves other blocks and replaces the orderly block', () => {
    const existing = [
      '[mcp_servers.other]',
      'url = "https://other.example/mcp"',
      '',
      '[mcp_servers.orderly]',
      'url = "https://old.example/mcp"',
      '',
    ].join('\n');

    const { content, changed } = upsertTomlBlock(
      existing,
      '[mcp_servers.orderly]\nurl = "https://mcp.orderly.network/"'
    );

    expect(changed).toBe(true);
    expect(content).toContain('[mcp_servers.other]');
    expect(content).toContain('url = "https://mcp.orderly.network/"');
    expect(content).not.toContain('https://old.example/mcp');
  });
});

describe('applySetup', () => {
  it('writes and merges a Cursor project config', async () => {
    const configPath = path.join(root, '.cursor', 'mcp.json');
    await mkdir(path.dirname(configPath), { recursive: true });
    await writeFile(
      configPath,
      JSON.stringify({ mcpServers: { other: { url: 'https://other.example/mcp' } } }, null, 2)
    );

    const result = await applySetup(options());

    expect(result.action).toBe('updated');
    expect(result.configPath).toBe(configPath);
    const config = JSON.parse(await readFile(configPath, 'utf8')) as {
      mcpServers: Record<string, unknown>;
    };
    expect(config.mcpServers.other).toEqual({ url: 'https://other.example/mcp' });
    expect(config.mcpServers.orderly).toEqual({ url: 'https://mcp.orderly.network/' });

    const rerun = await applySetup(options());
    expect(rerun.action).toBe('unchanged');
  });

  it('writes the current OpenCode shape, not .opencode/mcp.json', async () => {
    const result = await applySetup(options({ client: 'opencode' }));

    expect(result.action).toBe('created');
    const config = JSON.parse(await readFile(path.join(root, 'opencode.json'), 'utf8')) as {
      $schema: string;
      mcp: { servers: Record<string, unknown> };
    };
    expect(config.$schema).toBe('https://opencode.ai/config.json');
    expect(config.mcp.servers.orderly).toEqual({
      type: 'remote',
      url: 'https://mcp.orderly.network/',
      oauth: false,
    });

    await expect(readFile(path.join(root, '.opencode', 'mcp.json'), 'utf8')).rejects.toMatchObject({
      code: 'ENOENT',
    });
  });

  it('writes and merges a Codex TOML config', async () => {
    const configPath = path.join(root, '.codex', 'config.toml');
    await mkdir(path.dirname(configPath), { recursive: true });
    await writeFile(configPath, '[mcp_servers.other]\nurl = "https://other.example/mcp"\n');

    const result = await applySetup(options({ client: 'codex' }));

    expect(result.action).toBe('updated');
    const content = await readFile(configPath, 'utf8');
    expect(content).toContain('[mcp_servers.other]');
    expect(content).toContain('[mcp_servers.orderly]');
    expect(content).toContain('url = "https://mcp.orderly.network/"');

    const rerun = await applySetup(options({ client: 'codex' }));
    expect(rerun.action).toBe('unchanged');
  });

  it('writes the current VS Code Copilot config shape', async () => {
    const result = await applySetup(options({ client: 'vscode' }));

    expect(result.action).toBe('created');
    const config = JSON.parse(await readFile(path.join(root, '.mcp.json'), 'utf8')) as {
      mcpServers: Record<string, unknown>;
    };
    expect(config.mcpServers.orderly).toEqual({
      type: 'http',
      url: 'https://mcp.orderly.network/',
    });
  });

  it('initializes an empty JSON config file', async () => {
    const configPath = path.join(root, '.cursor', 'mcp.json');
    await mkdir(path.dirname(configPath), { recursive: true });
    await writeFile(configPath, '');

    const result = await applySetup(options());

    expect(result.action).toBe('updated');
    const config = JSON.parse(await readFile(configPath, 'utf8')) as {
      mcpServers: Record<string, unknown>;
    };
    expect(config.mcpServers.orderly).toEqual({
      url: 'https://mcp.orderly.network/',
    });
  });

  it('does not write in dry-run mode', async () => {
    const result = await applySetup(options({ dryRun: true }));

    expect(result.action).toBe('would-change');
    await expect(readFile(path.join(root, '.cursor', 'mcp.json'), 'utf8')).rejects.toMatchObject({
      code: 'ENOENT',
    });
  });

  it('returns manual instructions for Claude Code global scope', async () => {
    const result = await applySetup(options({ client: 'claude', scope: 'global' }));

    expect(result.action).toBe('manual');
    expect(result.configPath).toBeUndefined();
    expect(result.instructions).toContain('claude mcp add');
    expect(result.instructions).toContain('https://mcp.orderly.network/');
  });

  it('returns manual instructions instead of overwriting invalid JSON', async () => {
    const configPath = path.join(root, '.cursor', 'mcp.json');
    await mkdir(path.dirname(configPath), { recursive: true });
    await writeFile(configPath, '{ not json');

    const result = await applySetup(options());

    expect(result.action).toBe('manual');
    expect(result.instructions).toContain('not valid JSON');
  });
});
