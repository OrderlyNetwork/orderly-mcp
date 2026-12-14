import { describe, it, expect } from 'vitest';
import { buildMcpDiscoveryDocument } from '../discovery.js';

describe('buildMcpDiscoveryDocument', () => {
  it('returns the exact discovery document shape', () => {
    const doc = buildMcpDiscoveryDocument();
    expect(doc).toStrictEqual({
      version: '1.0.0',
      transport: 'http',
      url: 'https://mcp.orderly.network/',
      servers: [
        {
          name: 'orderly',
          url: 'https://mcp.orderly.network/',
          transport: 'http',
          authentication: 'none',
        },
      ],
    });
  });

  it('matches the expected wire format', () => {
    const json = JSON.stringify(buildMcpDiscoveryDocument());
    expect(json).toBe(
      '{"version":"1.0.0","transport":"http","url":"https://mcp.orderly.network/",' +
        '"servers":[{"name":"orderly","url":"https://mcp.orderly.network/","transport":"http",' +
        '"authentication":"none"}]}'
    );
  });

  it('returns a fresh object on each call', () => {
    const first = buildMcpDiscoveryDocument();
    const second = buildMcpDiscoveryDocument();
    expect(first).not.toBe(second);
    expect(first.servers).not.toBe(second.servers);
  });
});
