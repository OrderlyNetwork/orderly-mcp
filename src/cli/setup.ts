import { isDeepStrictEqual } from 'node:util';
import { promises as fs } from 'fs';
import path from 'path';
import deepmerge from 'deepmerge';
import { execa } from 'execa';
import fsExtra from 'fs-extra';
import {
  DEFAULT_MCP_URL,
  MCP_PACKAGE,
  getClientDefinition,
  getConfigPath,
  type ClientDefinition,
  type ClientName,
  type Scope,
  type Transport,
} from './clients.js';

export type SetupAction =
  'created' | 'updated' | 'unchanged' | 'native' | 'manual' | 'would-change';

export interface SetupOptions {
  client: ClientName;
  transport: Transport;
  scope: Scope;
  url?: string;
  cwd: string;
  home: string;
  env?: NodeJS.ProcessEnv;
  dryRun?: boolean;
  /** Tests can disable native CLI detection. */
  skipNative?: boolean;
}

export interface SetupResult {
  client: ClientName;
  label: string;
  transport: Transport;
  scope: Scope;
  serverName: 'orderly';
  endpoint?: string;
  configPath?: string;
  action: SetupAction;
  dryRun: boolean;
  nativeCommand?: string;
  nativeOutput?: string;
  instructions?: string;
  notes: string[];
}

type JsonRecord = Record<string, unknown>;

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function nest(pathParts: string[], value: unknown): JsonRecord {
  return pathParts.reduceRight<unknown>((acc, key) => ({ [key]: acc }), value) as JsonRecord;
}

export function setJsonEntry(
  root: unknown,
  pathParts: string[],
  entry: unknown,
  defaults?: JsonRecord
): { config: JsonRecord; changed: boolean } {
  if (!isRecord(root)) {
    throw new Error('Existing config is not a JSON object.');
  }

  const config = defaults ? (deepmerge(defaults, root) as JsonRecord) : root;
  let cursor: JsonRecord = config;

  for (let i = 0; i < pathParts.length - 1; i++) {
    const key = pathParts[i];
    if (!isRecord(cursor[key])) {
      cursor[key] = {};
    }
    cursor = cursor[key] as JsonRecord;
  }

  const last = pathParts[pathParts.length - 1];
  const changed = !isDeepStrictEqual(cursor[last], entry);
  cursor[last] = entry;

  return { config, changed };
}

export function upsertTomlBlock(
  existing: string,
  block: string
): { content: string; changed: boolean } {
  const header = block.split('\n')[0].trim();
  const lines = existing.split('\n');
  const start = lines.findIndex((line) => line.trim() === header);
  let next: string;

  if (start === -1) {
    const prefix = existing.replace(/\s+$/, '');
    next = `${prefix}${prefix ? '\n\n' : ''}${block.trim()}\n`;
  } else {
    let end = lines.length;
    for (let i = start + 1; i < lines.length; i++) {
      if (/^\s*\[/.test(lines[i])) {
        end = i;
        break;
      }
    }
    const before = lines.slice(0, start).join('\n').replace(/\s+$/, '');
    const after = lines.slice(end).join('\n').replace(/^\s+/, '');
    next = `${[before, block.trim(), after].filter(Boolean).join('\n\n')}\n`;
  }

  return { content: next, changed: next !== existing };
}

async function readFileIfExists(filePath: string): Promise<string | null> {
  try {
    return await fs.readFile(filePath, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return null;
    }
    throw error;
  }
}

async function commandExists(bin: string): Promise<boolean> {
  try {
    const result = await execa(process.platform === 'win32' ? 'where' : 'which', [bin], {
      reject: false,
      stdio: 'ignore',
    });
    return result.exitCode === 0;
  } catch {
    return false;
  }
}

async function runNative(command: string[], cwd: string): Promise<string> {
  const [bin, ...args] = command;
  if (!bin) {
    throw new Error('Native command is empty.');
  }

  const result = await execa(bin, args, {
    reject: false,
    stdio: 'pipe',
    cwd,
    timeout: 30_000,
  });
  if (result.timedOut) {
    throw new Error(`Command timed out after 30s: ${command.join(' ')}`);
  }
  if (result.exitCode !== 0) {
    throw new Error(
      `Command failed (${result.exitCode}): ${command.join(' ')}\n${result.stderr || result.stdout}`
    );
  }
  return [result.stdout, result.stderr].filter(Boolean).join('\n').trim();
}

function buildInstructions(
  client: ClientDefinition,
  transport: Transport,
  url: string,
  native?: string[]
): string {
  const lines: string[] = [];
  if (native) {
    lines.push(`Run: ${native.join(' ')}`);
    lines.push('');
  }

  const entry = client.jsonEntry?.(transport, url);
  if (entry && client.jsonPath) {
    lines.push('Or add this to your client config:');
    lines.push(JSON.stringify(nest(client.jsonPath, entry), null, 2));
    return lines.join('\n');
  }

  if (client.tomlBlock) {
    lines.push('Or add this to your client config:');
    lines.push(client.tomlBlock(transport, url));
    return lines.join('\n');
  }

  return lines.join('\n').trim();
}

function actionLabel(action: SetupAction): string {
  switch (action) {
    case 'created':
      return 'created';
    case 'updated':
      return 'updated';
    case 'unchanged':
      return 'already configured';
    case 'native':
      return 'configured';
    case 'manual':
      return 'needs manual setup';
    case 'would-change':
      return 'would be configured (dry run)';
  }
}

export async function applySetup(options: SetupOptions): Promise<SetupResult> {
  const client = getClientDefinition(options.client);
  if (!client) {
    throw new Error(`Unknown client: ${options.client}`);
  }

  const url = options.url || DEFAULT_MCP_URL;
  const env = options.env ?? process.env;
  const dryRun = Boolean(options.dryRun);
  const configPath = getConfigPath(client, options.scope, options.cwd, options.home, env);
  const native = client.nativeCommand?.(options.transport, options.scope, url);
  const notes: string[] = [];

  if (client.name === 'vscode') {
    notes.push(
      options.transport === 'http'
        ? 'VS Code can also add this from the Command Palette: MCP: Add Server → HTTP.'
        : 'VS Code can also add this from the Command Palette: MCP: Add Server → Command (stdio).'
    );
  }

  const base: Omit<SetupResult, 'action'> = {
    client: client.name,
    label: client.label,
    transport: options.transport,
    scope: options.scope,
    serverName: 'orderly',
    endpoint: options.transport === 'http' ? url : undefined,
    configPath: configPath ?? undefined,
    dryRun,
    notes,
  };

  const nativeAvailable =
    Boolean(native) && !options.skipNative ? await commandExists(native![0]) : false;

  if (native && nativeAvailable) {
    if (dryRun) {
      return { ...base, action: 'would-change', nativeCommand: native.join(' ') };
    }
    const nativeOutput = await runNative(native, options.cwd);
    return {
      ...base,
      action: 'native',
      nativeCommand: native.join(' '),
      nativeOutput,
    };
  }

  if (client.manualGlobal && options.scope === 'global') {
    return {
      ...base,
      action: 'manual',
      nativeCommand: native?.join(' '),
      instructions: buildInstructions(client, options.transport, url, native),
    };
  }

  if (!configPath) {
    return {
      ...base,
      action: 'manual',
      nativeCommand: native?.join(' '),
      instructions: buildInstructions(client, options.transport, url, native),
    };
  }

  if (client.tomlBlock) {
    const existing = (await readFileIfExists(configPath)) ?? '';
    const { content, changed } = upsertTomlBlock(
      existing,
      client.tomlBlock(options.transport, url)
    );
    const action: SetupAction = changed ? (existing.trim() ? 'updated' : 'created') : 'unchanged';

    if (dryRun) {
      return { ...base, action: changed ? 'would-change' : 'unchanged' };
    }

    if (changed) {
      await fsExtra.ensureDir(path.dirname(configPath));
      await fs.writeFile(configPath, content, 'utf8');
    }
    return { ...base, action };
  }

  if (client.jsonEntry && client.jsonPath) {
    const existing = await readFileIfExists(configPath);
    let parsed: unknown = {};
    if (existing !== null && existing.trim() !== '') {
      try {
        parsed = JSON.parse(existing);
      } catch {
        return {
          ...base,
          action: 'manual',
          instructions: `Cannot update ${configPath}: the file is not valid JSON.\n\n${buildInstructions(
            client,
            options.transport,
            url,
            native
          )}`,
        };
      }
      if (!isRecord(parsed)) {
        return {
          ...base,
          action: 'manual',
          instructions: `Cannot update ${configPath}: expected a JSON object.\n\n${buildInstructions(
            client,
            options.transport,
            url,
            native
          )}`,
        };
      }
    }

    const { config, changed } = setJsonEntry(
      parsed,
      client.jsonPath,
      client.jsonEntry(options.transport, url),
      client.jsonDefaults
    );
    const action: SetupAction = changed ? (existing === null ? 'created' : 'updated') : 'unchanged';

    if (dryRun) {
      return { ...base, action: changed ? 'would-change' : 'unchanged' };
    }

    if (changed) {
      await fsExtra.ensureDir(path.dirname(configPath));
      await fs.writeFile(configPath, `${JSON.stringify(config, null, 2)}\n`, 'utf8');
    }
    return { ...base, action };
  }

  return {
    ...base,
    action: 'manual',
    instructions: buildInstructions(client, options.transport, url, native),
  };
}

export function formatSetupResult(result: SetupResult): string {
  const lines: string[] = [];
  lines.push(`Orderly MCP ${actionLabel(result.action)} for ${result.label} (${result.scope}).`);

  if (result.transport === 'http') {
    lines.push(`Transport: Streamable HTTP — ${result.endpoint}`);
  } else {
    lines.push(`Transport: stdio — npx ${MCP_PACKAGE}`);
  }

  if (result.configPath) {
    lines.push(`Config: ${result.configPath}`);
  }
  if (result.nativeCommand) {
    lines.push(`Command: ${result.nativeCommand}`);
  }
  if (result.nativeOutput) {
    lines.push(result.nativeOutput);
  }
  if (result.instructions) {
    lines.push('');
    lines.push(result.instructions);
  }
  if (result.notes.length > 0) {
    lines.push('');
    lines.push(...result.notes);
  }

  lines.push('');
  lines.push(
    'Next: restart the client, then ask: "Search the Orderly docs for how to place my first order."'
  );

  return lines.join('\n');
}
