import { readFileSync } from 'fs';
import { afterAll, beforeAll, describe, it, expect } from 'vitest';
import express from 'express';
import type { Server } from 'http';
import type { AddressInfo } from 'net';
import { SUPPORTED_PROTOCOL_VERSIONS } from '@modelcontextprotocol/sdk/types.js';
import { APP_VERSION } from '../version.js';
import {
  AI_CATALOG_MEDIA_TYPE,
  SERVER_CARD_MEDIA_TYPE,
  SERVER_CARD_SCHEMA,
  buildAiCatalogDocument,
  buildMcpDiscoveryDocument,
  buildServerCard,
  registerDiscoveryRoutes,
} from '../discovery.js';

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

const serverJson = JSON.parse(
  readFileSync(new URL('../../server.json', import.meta.url), 'utf-8')
) as {
  name: string;
  title: string;
  description: string;
  version: string;
  websiteUrl: string;
  icons: unknown;
  repository: unknown;
};

describe('buildServerCard', () => {
  it('returns a schema-compliant server card', () => {
    const card = buildServerCard();
    expect(card.$schema).toBe(
      'https://static.modelcontextprotocol.io/schemas/v1/server-card.schema.json'
    );
    expect(card.$schema).toBe(SERVER_CARD_SCHEMA);
    expect(card.name).toBe('io.github.OrderlyNetwork/orderly-mcp');
    expect(card.name).toMatch(/^[a-zA-Z0-9.-]+\/[a-zA-Z0-9._-]+$/);
    expect(card.title).toBe('Orderly Network MCP');
    expect(card.description.length).toBeGreaterThanOrEqual(1);
    expect(card.description.length).toBeLessThanOrEqual(100);
    expect(card.version).toBe(APP_VERSION);
    expect(card.websiteUrl).toBe('https://orderly.network/docs/ai-agents/orderly-mcp');
    expect(card.icons).toStrictEqual([
      {
        src: 'https://avatars.githubusercontent.com/u/116062758?s=200&v=4',
        mimeType: 'image/png',
        sizes: ['200x200'],
      },
    ]);
    expect(card.repository).toStrictEqual({
      source: 'github',
      url: 'https://github.com/OrderlyNetwork/orderly-mcp',
    });
    expect(card.remotes).toStrictEqual([
      {
        type: 'streamable-http',
        url: 'https://mcp.orderly.network/',
        supportedProtocolVersions: SUPPORTED_PROTOCOL_VERSIONS,
      },
    ]);
  });

  it('keeps canonical metadata aligned with server.json', () => {
    const card = buildServerCard();
    expect(card.name).toBe(serverJson.name);
    expect(card.title).toBe(serverJson.title);
    expect(card.description).toBe(serverJson.description);
    expect(card.websiteUrl).toBe(serverJson.websiteUrl);
    expect(card.icons).toStrictEqual(serverJson.icons);
    expect(card.repository).toStrictEqual(serverJson.repository);
  });

  it('advertises the SDK-supported protocol versions', () => {
    const card = buildServerCard();
    const versions = card.remotes?.[0]?.supportedProtocolVersions ?? [];
    expect(versions.length).toBeGreaterThan(0);
    expect(versions).toStrictEqual([...SUPPORTED_PROTOCOL_VERSIONS]);
  });

  it('returns a fresh object on each call', () => {
    const first = buildServerCard();
    const second = buildServerCard();
    expect(first).not.toBe(second);
    expect(first.remotes).not.toBe(second.remotes);
    expect(first.icons).not.toBe(second.icons);
  });
});

describe('buildAiCatalogDocument', () => {
  it('returns the exact AI Catalog document', () => {
    expect(buildAiCatalogDocument()).toStrictEqual({
      specVersion: '1.0',
      entries: [
        {
          identifier: 'urn:air:orderly.network:mcp:orderly',
          type: 'application/mcp-server-card+json',
          url: 'https://mcp.orderly.network/server-card',
        },
      ],
    });
  });

  it('returns a fresh object on each call', () => {
    const first = buildAiCatalogDocument();
    const second = buildAiCatalogDocument();
    expect(first).not.toBe(second);
    expect(first.entries).not.toBe(second.entries);
  });
});

describe('discovery HTTP routes', () => {
  let httpServer: Server;
  let baseUrl: string;

  beforeAll(async () => {
    const app = express();
    registerDiscoveryRoutes(app);
    await new Promise<void>((resolve) => {
      httpServer = app.listen(0, '127.0.0.1', () => resolve());
    });
    const { port } = httpServer.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) => {
      httpServer.close((error) => (error ? reject(error) : resolve()));
    });
  });

  it('serves /server-card with card media type, caching, CORS, and ETag', async () => {
    const res = await fetch(`${baseUrl}/server-card`, {
      headers: { accept: SERVER_CARD_MEDIA_TYPE },
    });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe(SERVER_CARD_MEDIA_TYPE);
    expect(res.headers.get('cache-control')).toBe('public, max-age=3600');
    expect(res.headers.get('access-control-allow-origin')).toBe('*');
    expect(res.headers.get('access-control-allow-methods')).toBe('GET');
    expect(res.headers.get('access-control-allow-headers')).toBe('Content-Type, If-None-Match');
    expect(res.headers.get('access-control-expose-headers')).toBe('ETag');
    expect(res.headers.get('etag')).toMatch(/^".+"$/);
    expect(await res.json()).toStrictEqual(buildServerCard());
  });

  it('honors If-None-Match with 304 on /server-card', async () => {
    const first = await fetch(`${baseUrl}/server-card`);
    const etag = first.headers.get('etag');
    expect(etag).toBeTruthy();

    const notModified = await fetch(`${baseUrl}/server-card`, {
      headers: { 'if-none-match': etag as string },
    });
    expect(notModified.status).toBe(304);
    expect(await notModified.text()).toBe('');

    const changed = await fetch(`${baseUrl}/server-card`, {
      headers: { 'if-none-match': '"something-else"' },
    });
    expect(changed.status).toBe(200);
  });

  it('serves legacy server card mirrors with application/json', async () => {
    const card = buildServerCard();
    for (const path of ['/.well-known/mcp/server-card.json', '/.well-known/mcp.json']) {
      const res = await fetch(`${baseUrl}${path}`);
      expect(res.status, path).toBe(200);
      expect(res.headers.get('content-type'), path).toBe('application/json');
      expect(res.headers.get('access-control-allow-origin'), path).toBe('*');
      expect(await res.json(), path).toStrictEqual(card);
    }
  });

  it('keeps the existing /.well-known/mcp discovery document intact', async () => {
    const res = await fetch(`${baseUrl}/.well-known/mcp`);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('application/json');
    expect(await res.json()).toStrictEqual(buildMcpDiscoveryDocument());
  });

  it('serves the AI Catalog at /.well-known/ai-catalog.json', async () => {
    const res = await fetch(`${baseUrl}/.well-known/ai-catalog.json`);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe(AI_CATALOG_MEDIA_TYPE);
    expect(res.headers.get('access-control-allow-origin')).toBe('*');
    expect(await res.json()).toStrictEqual(buildAiCatalogDocument());
  });
});
