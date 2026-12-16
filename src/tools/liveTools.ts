// Aggregation point for the live (network-backed) tool catalogue. server.ts
// spreads these into listTools and dispatches by name in callTool.

import { accountLiveTools } from './liveAccount.js';
import { analyticsLiveTools } from './liveAnalytics.js';
import type { LiveToolDefinition } from './liveApi.js';
import { marketLiveTools } from './liveMarket.js';

export const LIVE_TOOLS: LiveToolDefinition[] = [
  ...marketLiveTools,
  ...accountLiveTools,
  ...analyticsLiveTools,
];

export const liveToolByName = new Map<string, LiveToolDefinition>(
  LIVE_TOOLS.map((tool) => [tool.name, tool])
);

// Live tools hit upstream APIs, so unlike the bundled-data tools they are
// open-world (though still read-only, non-destructive, and idempotent).
export function liveToolListEntry(tool: LiveToolDefinition) {
  return {
    name: tool.name,
    title: tool.title,
    annotations: {
      title: tool.title,
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: true,
    },
    description: tool.description,
    inputSchema: tool.inputSchema,
  };
}
