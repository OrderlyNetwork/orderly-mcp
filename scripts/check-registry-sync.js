#!/usr/bin/env node

/**
 * Detect version drift between this repo, npm, and the official MCP registry.
 *
 * Releases are cut by tagging master; CI then publishes the tag to npm
 * (release.yaml) and to the official MCP registry (publish-registry.yaml).
 * The registry has historically lagged months behind, and a release can happen
 * without this repo being pulled. This check compares the versions recorded in
 * the repo against both registries so drift is caught on push and on a weekly
 * schedule instead of at the next failed release.
 *
 * Rules:
 * - package.json and server.json must agree with each other (ERROR).
 * - local version >= npm latest: behind npm means a release was published
 *   without pulling (ERROR); ahead of npm is a pending release (INFO).
 * - official MCP registry latest should match npm latest; registry lag is
 *   external and transient (WARNING, never an error).
 * - network failures are warnings: CI must not flake on an unreachable
 *   registry. Only definitive version mismatches exit non-zero.
 *
 * The comparison logic is exported as pure functions and unit-tested in
 * src/__tests__/registrySync.test.js; everything below `main()` is thin CLI
 * wiring.
 *
 * Usage: node scripts/check-registry-sync.js
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const projectRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

const NPM_PACKAGE = '@orderly.network/mcp-server';
const NPM_LATEST_URL = `https://registry.npmjs.org/${NPM_PACKAGE}/latest`;
const MCP_REGISTRY_URL =
  'https://registry.modelcontextprotocol.io/v0.1/servers?search=orderly-mcp';
const MCP_SERVER_NAME = 'io.github.OrderlyNetwork/orderly-mcp';
const FETCH_TIMEOUT_MS = 15_000;

// ── pure comparison logic ─────────────────────────────────────────────────────

// Numeric segment-wise semver comparison. Prerelease/build suffixes are
// ignored: every version published here is plain major.minor.patch.
export function compareVersions(a, b) {
  const segments = (v) =>
    String(v)
      .split('-')[0]
      .split('.')
      .map((n) => Number.parseInt(n, 10) || 0);
  const pa = segments(a);
  const pb = segments(b);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i += 1) {
    const da = pa[i] ?? 0;
    const db = pb[i] ?? 0;
    if (da > db) return 1;
    if (da < db) return -1;
  }
  return 0;
}

// Pick this server's entry out of a registry search response. The response
// lists one entry per published version; the authoritative latest is the entry
// flagged `_meta["io.modelcontextprotocol.registry/official"].isLatest`. Falls
// back to the highest version when nothing is flagged. Returns
// { version, isLatest } or null when the registry has no entry for the server.
export function findMcpRegistryEntry(payload, name = MCP_SERVER_NAME) {
  const items = Array.isArray(payload?.servers) ? payload.servers : [];
  let flagged = null;
  let highest = null;
  for (const item of items) {
    const server = item?.server ?? item;
    if (!server || server.name !== name) continue;
    const { version } = server;
    if (typeof version !== 'string') continue;
    const isLatest = item?._meta?.['io.modelcontextprotocol.registry/official']?.isLatest === true;
    if (isLatest) flagged = { version, isLatest: true };
    if (!highest || compareVersions(version, highest.version) > 0) {
      highest = { version, isLatest };
    }
  }
  return flagged ?? highest;
}

// Compare local, npm, and registry versions. npmLatest/registryLatest are
// null when the respective registry could not be consulted. Returns
// { findings: [{ level, message }], exitCode } — exitCode is 1 only for
// definitive mismatches (local behind npm, or the two local files disagreeing).
export function evaluateSync({ localVersion, serverJsonVersion, npmLatest, registryLatest }) {
  const findings = [];
  const add = (level, message) => findings.push({ level, message });

  if (serverJsonVersion && serverJsonVersion !== localVersion) {
    add(
      'error',
      `package.json (${localVersion}) and server.json (${serverJsonVersion}) disagree — ` +
        `run: node scripts/bump-version.js ${localVersion}`
    );
  }

  if (npmLatest) {
    const cmp = compareVersions(localVersion, npmLatest);
    if (cmp < 0) {
      add(
        'error',
        `local version ${localVersion} is behind npm latest ${npmLatest} — ` +
          `a release was published without updating this repo; pull master and re-run`
      );
    } else if (cmp > 0) {
      add('info', `local version ${localVersion} is ahead of npm latest ${npmLatest} — release pending`);
    } else {
      add('ok', `local version ${localVersion} matches npm latest`);
    }
  } else {
    add('warning', 'npm latest unavailable (registry unreachable or package not found) — npm comparison skipped');
  }

  if (registryLatest) {
    if (!npmLatest) {
      add('warning', `official MCP registry latest is ${registryLatest}, but npm latest is unknown — not comparable`);
    } else if (registryLatest === npmLatest) {
      add('ok', `official MCP registry latest matches npm latest (${npmLatest})`);
    } else if (compareVersions(registryLatest, npmLatest) < 0) {
      add(
        'warning',
        `official MCP registry latest ${registryLatest} lags npm latest ${npmLatest} — ` +
          `registry sync is external and transient; it catches up via publish-registry.yaml`
      );
    } else {
      add(
        'warning',
        `official MCP registry latest ${registryLatest} is ahead of npm latest ${npmLatest} — investigate`
      );
    }
  } else {
    add(
      'warning',
      `official MCP registry entry unavailable (registry unreachable or no entry for ${MCP_SERVER_NAME}) — registry comparison skipped`
    );
  }

  const hasError = findings.some((f) => f.level === 'error');
  return { findings, exitCode: hasError ? 1 : 0 };
}

// ── CLI wiring ────────────────────────────────────────────────────────────────

async function fetchJson(url) {
  const res = await fetch(url, {
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    headers: { accept: 'application/json' },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} from ${new URL(url).host}`);
  return res.json();
}

function readLocalVersions() {
  const pkg = JSON.parse(fs.readFileSync(path.join(projectRoot, 'package.json'), 'utf-8'));
  const server = JSON.parse(fs.readFileSync(path.join(projectRoot, 'server.json'), 'utf-8'));
  return { localVersion: pkg.version, serverJsonVersion: server.version };
}

const ICONS = { ok: '✅', info: 'ℹ️ ', warning: '⚠️ ', error: '❌' };

async function main() {
  const { localVersion, serverJsonVersion } = readLocalVersions();
  console.log(`local versions: package.json ${localVersion}, server.json ${serverJsonVersion}`);

  let npmLatest = null;
  try {
    const npm = await fetchJson(NPM_LATEST_URL);
    npmLatest = typeof npm.version === 'string' ? npm.version : null;
  } catch (err) {
    console.log(`${ICONS.warning} npm query failed: ${err.message}`);
  }

  let registryLatest = null;
  try {
    const payload = await fetchJson(MCP_REGISTRY_URL);
    const entry = findMcpRegistryEntry(payload);
    registryLatest = entry ? entry.version : null;
    if (!entry) {
      console.log(`${ICONS.warning} no entry for ${MCP_SERVER_NAME} in the official MCP registry`);
    }
  } catch (err) {
    console.log(`${ICONS.warning} MCP registry query failed: ${err.message}`);
  }

  const { findings, exitCode } = evaluateSync({
    localVersion,
    serverJsonVersion,
    npmLatest,
    registryLatest,
  });
  for (const { level, message } of findings) {
    console.log(`${ICONS[level]} ${message}`);
  }
  process.exit(exitCode);
}

const invokedPath = process.argv[1] ? path.resolve(process.argv[1]) : '';
if (invokedPath === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(`${ICONS.error} check-registry-sync failed: ${err.message}`);
    process.exit(1);
  });
}