import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { describe, it, expect } from 'vitest';
import {
  compareVersions,
  evaluateSync,
  findMcpRegistryEntry,
} from '../../scripts/check-registry-sync.js';

const OFFICIAL_META = 'io.modelcontextprotocol.registry/official';
const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const readJson = (name) => JSON.parse(fs.readFileSync(path.join(projectRoot, name), 'utf-8'));

describe('server.json registry metadata', () => {
  const server = readJson('server.json');
  const pkg = readJson('package.json');

  it('has title, websiteUrl, and icons', () => {
    expect(server.title).toBe('Orderly Network MCP');
    expect(server.websiteUrl).toBe('https://orderly.network/docs/ai-agents/orderly-mcp');
    expect(server.icons).toEqual([
      {
        src: 'https://avatars.githubusercontent.com/u/116062758?s=200&v=4',
        mimeType: 'image/png',
        sizes: ['200x200'],
      },
    ]);
  });

  it('keeps version parity with package.json', () => {
    expect(server.version).toBe(pkg.version);
    for (const pkgEntry of server.packages ?? []) {
      expect(pkgEntry.version).toBe(pkg.version);
    }
  });

  it('keeps description, registry name, and package identity aligned', () => {
    expect(server.description).toBe(pkg.description);
    expect(pkg.mcpName).toBe(server.name);
    expect(server.packages.map((entry) => entry.identifier)).toContain(pkg.name);
  });
});

describe('compareVersions', () => {
  it('orders plain semver segments', () => {
    expect(compareVersions('1.6.2', '1.7.0')).toBe(-1);
    expect(compareVersions('1.7.0', '1.6.2')).toBe(1);
    expect(compareVersions('1.7.0', '1.7.0')).toBe(0);
    expect(compareVersions('1.8.0', '1.7.99')).toBe(1);
    expect(compareVersions('2.0.0', '1.99.99')).toBe(1);
  });

  it('pads missing segments with zeros', () => {
    expect(compareVersions('1.7', '1.7.0')).toBe(0);
    expect(compareVersions('1.7', '1.7.1')).toBe(-1);
  });
});

describe('findMcpRegistryEntry', () => {
  const entry = (name, version, isLatest) => ({
    server: { name, version },
    _meta: { [OFFICIAL_META]: { isLatest } },
  });

  it('prefers the entry flagged isLatest and ignores other servers', () => {
    const payload = {
      servers: [
        entry('io.github.SomeoneElse/other', '9.9.9', true),
        entry('io.github.OrderlyNetwork/orderly-mcp', '1.0.2', false),
        entry('io.github.OrderlyNetwork/orderly-mcp', '1.6.2', true),
      ],
    };
    expect(findMcpRegistryEntry(payload)).toStrictEqual({ version: '1.6.2', isLatest: true });
  });

  it('falls back to the highest version when nothing is flagged', () => {
    const payload = {
      servers: [
        entry('io.github.OrderlyNetwork/orderly-mcp', '1.5.11', false),
        entry('io.github.OrderlyNetwork/orderly-mcp', '1.6.2', false),
        entry('io.github.OrderlyNetwork/orderly-mcp', '1.0.2', false),
      ],
    };
    expect(findMcpRegistryEntry(payload)).toStrictEqual({ version: '1.6.2', isLatest: false });
  });

  it('returns null when the registry has no entry for the server', () => {
    expect(findMcpRegistryEntry({ servers: [] })).toBeNull();
    expect(
      findMcpRegistryEntry({ servers: [entry('io.github.Other/x', '1.0.0', true)] })
    ).toBeNull();
    expect(findMcpRegistryEntry(undefined)).toBeNull();
  });
});

describe('evaluateSync', () => {
  const base = { localVersion: '1.7.0', serverJsonVersion: '1.7.0' };
  const levels = (r) => r.findings.map((f) => f.level);
  const messages = (r) => r.findings.map((f) => f.message).join('\n');

  it('errors when the local version is behind npm', () => {
    const r = evaluateSync({
      localVersion: '1.6.1',
      serverJsonVersion: '1.6.1',
      npmLatest: '1.7.0',
      registryLatest: '1.7.0',
    });
    expect(r.exitCode).toBe(1);
    expect(levels(r)).toContain('error');
    expect(messages(r)).toMatch(/behind npm latest 1\.7\.0/);
  });

  it('is ok (release pending) when the local version is ahead of npm', () => {
    const r = evaluateSync({ ...base, npmLatest: '1.6.2', registryLatest: '1.6.2' });
    expect(r.exitCode).toBe(0);
    expect(levels(r)).not.toContain('error');
    expect(r.findings.some((f) => f.level === 'info' && /release pending/.test(f.message))).toBe(true);
  });

  it('warns (but stays green) when the official registry lags npm', () => {
    const r = evaluateSync({ ...base, npmLatest: '1.6.2', registryLatest: '1.6.1' });
    expect(r.exitCode).toBe(0);
    expect(levels(r)).not.toContain('error');
    const lag = r.findings.find((f) => f.level === 'warning');
    expect(lag).toBeDefined();
    expect(lag.message).toMatch(/lags npm latest 1\.6\.2/);
  });

  it('is all-ok when local, npm, and registry match', () => {
    const r = evaluateSync({
      localVersion: '1.6.2',
      serverJsonVersion: '1.6.2',
      npmLatest: '1.6.2',
      registryLatest: '1.6.2',
    });
    expect(r.exitCode).toBe(0);
    expect(r.findings.every((f) => f.level === 'ok')).toBe(true);
  });

  it('warns without failing when a registry is unreachable', () => {
    const r = evaluateSync({ ...base, npmLatest: null, registryLatest: null });
    expect(r.exitCode).toBe(0);
    expect(r.findings.filter((f) => f.level === 'warning')).toHaveLength(2);
  });

  it('errors when package.json and server.json disagree', () => {
    const r = evaluateSync({ ...base, serverJsonVersion: '1.6.2', npmLatest: '1.7.0', registryLatest: '1.7.0' });
    expect(r.exitCode).toBe(1);
    expect(messages(r)).toMatch(/package\.json \(1\.7\.0\) and server\.json \(1\.6\.2\) disagree/);
  });
});