#!/usr/bin/env node

import { homedir } from 'os';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { Command } from 'commander';
import kleur from 'kleur';
import prompts from 'prompts';
import { z } from 'zod';
import { CLIENTS, DEFAULT_MCP_URL } from './clients.js';
import { applySetup, formatSetupResult, type SetupResult } from './setup.js';
import { createMcpServer } from '../server.js';

const { cyan, green, red, yellow } = kleur;

const setupOptionsSchema = z.object({
  client: z.enum(['claude', 'cursor', 'vscode', 'codex', 'opencode', 'gemini']),
  transport: z.enum(['http', 'stdio']).default('http'),
  scope: z.enum(['global', 'project']).optional(),
  url: z.string().url().default(DEFAULT_MCP_URL),
  dryRun: z.boolean().default(false),
  json: z.boolean().default(false),
  yes: z.boolean().default(false),
});

export interface InitCommandOptions {
  client?: string;
  transport?: string;
  scope?: string;
  url?: string;
  dryRun?: boolean;
  json?: boolean;
  yes?: boolean;
}

function logError(message: string): void {
  console.error(red('✗'), message);
}

function printHuman(result: SetupResult): void {
  const prefix =
    result.action === 'manual' || result.action === 'would-change' ? yellow('ℹ') : green('✓');

  console.log(`${prefix} ${formatSetupResult(result).split('\n')[0]}`);

  const lines = formatSetupResult(result).split('\n').slice(1);
  for (const line of lines) {
    if (
      line.startsWith('Transport:') ||
      line.startsWith('Config:') ||
      line.startsWith('Command:')
    ) {
      console.log(cyan('ℹ'), line);
    } else {
      console.log(line);
    }
  }
}

async function resolveClient(opts: InitCommandOptions, yes: boolean): Promise<string | undefined> {
  if (opts.client) {
    return opts.client;
  }

  if (yes || !process.stdin.isTTY) {
    return undefined;
  }

  const response = await prompts({
    type: 'select',
    name: 'client',
    message: 'Which MCP client are you using?',
    choices: CLIENTS.map((client) => ({
      title: client.label,
      value: client.name,
    })),
  });

  return response.client as string | undefined;
}

export async function handleInit(opts: InitCommandOptions, command: Command): Promise<void> {
  try {
    const parentOpts = (command.parent?.opts() as { cwd?: string }) || {};
    const cwd = parentOpts.cwd || process.cwd();
    const yes = Boolean(opts.yes);
    const client = await resolveClient(opts, yes);

    if (!client) {
      const names = CLIENTS.map((entry) => entry.name).join(', ');
      throw new Error(`A client is required in non-interactive mode. Pass --client <${names}>.`);
    }

    const parsed = setupOptionsSchema.parse({
      client,
      transport: opts.transport,
      scope: opts.scope,
      url: opts.url,
      dryRun: opts.dryRun,
      json: opts.json,
      yes,
    });

    const scope = parsed.scope ?? (parsed.transport === 'http' ? 'global' : 'project');

    const result = await applySetup({
      client: parsed.client,
      transport: parsed.transport,
      scope,
      url: parsed.url,
      cwd,
      home: homedir(),
      env: process.env,
      dryRun: parsed.dryRun,
    });

    if (parsed.json) {
      console.log(JSON.stringify(result, null, 2));
    } else {
      printHuman(result);
    }
  } catch (error) {
    if (error instanceof z.ZodError) {
      logError(
        error.issues
          .map((issue) => `${issue.path.join('.') || 'option'}: ${issue.message}`)
          .join('\n')
      );
    } else if (error instanceof Error) {
      logError(error.message);
    } else {
      logError('An unknown error occurred');
    }
    process.exit(1);
  }
}

export async function handleMcpServer(): Promise<void> {
  const server = createMcpServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error('Orderly Network MCP Server running on stdio');
}
