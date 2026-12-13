#!/usr/bin/env node
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { ArkheHttpClient } from './client.js';
import { createArkheMcpServer } from './server.js';

async function main() {
  const client = new ArkheHttpClient();
  const server = createArkheMcpServer(client);
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err) => {
  console.error('[arkhe-mcp] fatal:', err);
  process.exit(1);
});
