#!/usr/bin/env node
import express from 'express';
import cors from 'cors';
import { pinoHttp } from 'pino-http';
import pino from 'pino';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { createClinikoServer } from './server.js';
import * as dotenv from 'dotenv'

// Load environment variables from .env file if present
dotenv.config();

const PORT = parseInt(process.env.PORT || '3000', 10);
const HOST = process.env.HOST || 'localhost';
const ALLOWED_ORIGINS = process.env.ALLOWED_ORIGINS?.split(',') || ['*'];

// Create Express app
const app = express();

// Configure logger
const logger = pino({
  transport: {
    target: 'pino-pretty',
    options: {
      colorize: true
    }
  }
});

// Enable CORS
app.use(cors({
  origin: ALLOWED_ORIGINS[0] === '*' ? '*' : ALLOWED_ORIGINS,
  methods: ['GET', 'POST', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'mcp-session-id'],
  exposedHeaders: ['mcp-session-id'],
}));

// Parse JSON bodies
app.use(express.json({ limit: '10mb' }));

// Add logging middleware - only log POST requests
app.use(pinoHttp({
  logger,
  autoLogging: {
    ignore: (req) => req.method !== 'POST'
  },
  serializers: {
    req: (req: any) => ({
      id: req.id,
      method: req.method,
      url: req.url,
      body: req.raw.body
    }),
    res: (res: any) => ({
      statusCode: res.statusCode,
    })
  }
}));

// Health check endpoint
app.get('/health', (_req, res) => {
  res.json({
    status: 'healthy',
    server: 'mcp-cliniko',
    mode: 'sessionless-http',
    version: '1.0.0'
  });
});

// Middleware to extract and validate API key from headers
const extractApiKey = (req: express.Request, res: express.Response, next: express.NextFunction) => {
  // Check multiple possible header names for flexibility
  const apiKey = req.headers['x-cliniko-api-key'] as string ||
    req.headers['authorization']?.replace(/^Bearer\s+/i, '') as string;

  if (!apiKey) {
    return res.status(401).json({
      jsonrpc: '2.0',
      error: {
        code: -32001,
        message: 'Authentication required: Missing API key',
        data: 'Provide API key via X-Cliniko-API-Key header or Authorization: Bearer header'
      },
      id: null
    });
  }

  // Store API key in request for later use
  (req as any).clinikoApiKey = apiKey;
  next();
};

// MCP endpoint - creates per-request server instances with user API keys
// This handles POST, GET (for SSE), and DELETE requests
app.all('/mcp', extractApiKey, async (req, res) => {
  try {
    const apiKey = (req as any).clinikoApiKey;

    // Create a new MCP server instance for this request with the user's API key
    const mcpServer = createClinikoServer(apiKey);

    // Create a new sessionless transport for this request
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined, // Sessionless mode
      enableJsonResponse: true, // Return JSON responses instead of SSE streams
    });

    // Connect the transport to the server
    await mcpServer.connect(transport);

    // Handle the request through the transport
    await transport.handleRequest(req, res, req.body);

    // Clean up after the request completes
    // Note: We don't await these as the response has already been sent
    res.on('close', () => {
      void transport.close();
    });
  } catch (error) {
    console.error('Error handling MCP request:', error);

    if (!res.headersSent) {
      res.status(500).json({
        jsonrpc: '2.0',
        error: {
          code: -32603,
          message: 'Internal error',
          data: error instanceof Error ? error.message : String(error)
        },
        id: null
      });
    }
  }
});

// 404 handler
app.use((_req, res) => {
  res.status(404).json({
    error: 'Not found',
    message: 'Use POST /mcp for MCP requests or GET /health for health checks'
  });
});

// Start server
const server = app.listen(PORT, HOST, () => {
  console.log(`\n🚀 MCP Cliniko HTTP Server Started`);
  console.log(`━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━`);
  console.log(`Mode:     Sessionless HTTP`);
  console.log(`URL:      http://${HOST}:${PORT}`);
  console.log(`\nEndpoints:`);
  console.log(`  POST http://${HOST}:${PORT}/mcp - MCP JSON-RPC endpoint`);
  console.log(`  GET  http://${HOST}:${PORT}/health - Health check`);
  console.log(`━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n`);
});

// Graceful shutdown
const shutdown = async () => {
  console.log('\n\nShutting down gracefully...');

  server.close(() => {
    console.log('Server closed successfully');
    process.exit(0);
  });

  // Force exit after 10 seconds
  setTimeout(() => {
    console.error('Forced shutdown after timeout');
    process.exit(1);
  }, 10000);
};

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
