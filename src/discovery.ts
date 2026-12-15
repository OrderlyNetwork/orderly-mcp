// MCP discovery documents:
// - GET /.well-known/mcp (emerging Prisma-style convention advertising an MCP endpoint)
// - GET /server-card (MCP Server Card, SEP-2127 / ext-server-card)
// - GET /.well-known/mcp/server-card.json and /.well-known/mcp.json (legacy card mirrors)
// - GET /.well-known/ai-catalog.json (AI Catalog pointing at the Server Card)

import { createHash } from 'crypto';
import type { Express, Request, Response } from 'express';
import { SUPPORTED_PROTOCOL_VERSIONS } from '@modelcontextprotocol/sdk/types.js';
import { APP_VERSION } from './version.js';

export const MCP_URL = 'https://mcp.orderly.network/';
export const SERVER_CARD_SCHEMA =
  'https://static.modelcontextprotocol.io/schemas/v1/server-card.schema.json';
export const SERVER_CARD_MEDIA_TYPE = 'application/mcp-server-card+json';
export const AI_CATALOG_MEDIA_TYPE = 'application/ai-catalog+json';

const SERVER_NAME = 'io.github.OrderlyNetwork/orderly-mcp';
const SERVER_TITLE = 'Orderly Network MCP';
const SERVER_DESCRIPTION =
  'Orderly Network MCP: docs, SDK symbols, APIs, contracts + live read-only market and account data';
const SERVER_WEBSITE_URL = 'https://orderly.network/docs/ai-agents/orderly-mcp';
const SERVER_ICON_URL = 'https://avatars.githubusercontent.com/u/116062758?s=200&v=4';
const SERVER_REPOSITORY_URL = 'https://github.com/OrderlyNetwork/orderly-mcp';
const SERVER_CARD_CACHE_CONTROL = 'public, max-age=3600';

export const SERVER_CARD_PATHS = new Set([
  '/server-card',
  '/.well-known/mcp/server-card.json',
  '/.well-known/mcp.json',
]);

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

export interface ServerCardIcon {
  src: string;
  mimeType?: string;
  sizes?: string[];
  theme?: 'light' | 'dark';
}

export interface ServerCardRemote {
  type: 'sse' | 'streamable-http';
  url: string;
  supportedProtocolVersions?: string[];
}

export interface ServerCardRepository {
  source: string;
  url: string;
  id?: string;
  subfolder?: string;
}

export interface ServerCard {
  $schema: string;
  name: string;
  title?: string;
  description: string;
  version: string;
  websiteUrl?: string;
  icons?: ServerCardIcon[];
  repository?: ServerCardRepository;
  remotes?: ServerCardRemote[];
}

export interface AiCatalogEntry {
  identifier: string;
  type: string;
  url?: string;
  data?: ServerCard;
}

export interface AiCatalogDocument {
  specVersion: string;
  entries: AiCatalogEntry[];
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

export function buildServerCard(): ServerCard {
  return {
    $schema: SERVER_CARD_SCHEMA,
    name: SERVER_NAME,
    title: SERVER_TITLE,
    description: SERVER_DESCRIPTION,
    version: APP_VERSION,
    websiteUrl: SERVER_WEBSITE_URL,
    icons: [
      {
        src: SERVER_ICON_URL,
        mimeType: 'image/png',
        sizes: ['200x200'],
      },
    ],
    repository: {
      source: 'github',
      url: SERVER_REPOSITORY_URL,
    },
    remotes: [
      {
        type: 'streamable-http',
        url: MCP_URL,
        supportedProtocolVersions: [...SUPPORTED_PROTOCOL_VERSIONS],
      },
    ],
  };
}

export function buildAiCatalogDocument(): AiCatalogDocument {
  return {
    specVersion: '1.0',
    entries: [
      {
        identifier: 'urn:air:orderly.network:mcp:orderly',
        type: SERVER_CARD_MEDIA_TYPE,
        url: `${MCP_URL}server-card`,
      },
    ],
  };
}

export function applyServerCardCors(res: Response): void {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, If-None-Match');
  res.setHeader('Access-Control-Expose-Headers', 'ETag');
}

function etagFor(body: string): string {
  return `"${createHash('sha256').update(body).digest('hex')}"`;
}

function ifNoneMatchMatches(header: string | string[] | undefined, etag: string): boolean {
  if (!header) return false;
  const value = Array.isArray(header) ? header.join(',') : header;
  return value.split(',').some((candidate) => {
    const tag = candidate.trim();
    return tag === '*' || tag === etag || tag === `W/${etag}`;
  });
}

function sendJsonWithEtag(
  req: Request,
  res: Response,
  payload: unknown,
  contentType: string
): void {
  const body = JSON.stringify(payload);
  const etag = etagFor(body);
  res.setHeader('Content-Type', contentType);
  res.setHeader('Cache-Control', SERVER_CARD_CACHE_CONTROL);
  res.setHeader('ETag', etag);

  if (ifNoneMatchMatches(req.headers['if-none-match'], etag)) {
    res.status(304).end();
    return;
  }

  res.status(200);
  res.setHeader('Content-Length', String(Buffer.byteLength(body)));
  if (req.method === 'HEAD') {
    res.end();
  } else {
    res.end(body);
  }
}

export function registerDiscoveryRoutes(app: Express): void {
  // MCP discovery document (/.well-known/mcp convention). Express also serves
  // HEAD requests on GET routes, so this covers GET and HEAD.
  app.get('/.well-known/mcp', (_req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.json(buildMcpDiscoveryDocument());
  });

  // MCP Server Card (SEP-2127) at the reserved streamable-HTTP /server-card
  // suffix, served with its registered media type and validator/CORS headers.
  app.get('/server-card', (req, res) => {
    applyServerCardCors(res);
    sendJsonWithEtag(req, res, buildServerCard(), SERVER_CARD_MEDIA_TYPE);
  });

  // Legacy mirrors probed by existing scanners; same card body, JSON media type.
  for (const legacyPath of ['/.well-known/mcp/server-card.json', '/.well-known/mcp.json']) {
    app.get(legacyPath, (req, res) => {
      applyServerCardCors(res);
      sendJsonWithEtag(req, res, buildServerCard(), 'application/json');
    });
  }

  // AI Catalog advertising the Server Card URL.
  app.get('/.well-known/ai-catalog.json', (req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    sendJsonWithEtag(req, res, buildAiCatalogDocument(), AI_CATALOG_MEDIA_TYPE);
  });
}
