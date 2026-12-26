#!/usr/bin/env node
// Stdout carries JSON-RPC only: log to stderr.
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { CloakedService } from '../core/service';
import { createCloakedMcpServer } from './create-server';

try {
  const service = new CloakedService();
  const server = createCloakedMcpServer(service);

  let closing = false;
  const shutdown = async () => {
    if (closing) return;
    closing = true;
    await server.close().catch(() => {});
    service.close();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
  // The client closes stdin when it disconnects.
  process.stdin.on('end', shutdown);

  await server.connect(new StdioServerTransport());
} catch (error) {
  console.error('[cloaked-mcp] Failed to start:', error);
  process.exit(1);
}
