#!/usr/bin/env node
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { createClinikoServer } from './server.js';

const API_KEY = process.env.CLINIKO_API_KEY;

if (!API_KEY) {
  // Exit silently if no API key - MCP protocol doesn't allow stderr output
  process.exit(1);
}

// Create the server instance
const server = createClinikoServer(API_KEY);

// Main server loop
async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  
  // Keep the process running
  process.on('SIGINT', async () => {
    await server.close();
    process.exit(0);
  });
}

// Start the server
main().catch((error) => {
  process.exit(1);
});