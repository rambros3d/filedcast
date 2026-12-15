#!/usr/bin/env node
/**
 * Fieldcast MCP stdio-to-Streamable-HTTP Bridge
 *
 * Bridges stdio-only MCP clients (e.g. Claude Desktop) to Fieldcast's local
 * Streamable HTTP endpoint (`http://127.0.0.1:<port>/mcp`) with Bearer auth.
 *
 * Usage:
 *   FIELDCAST_MCP_URL=http://127.0.0.1:47832/mcp \
 *   FIELDCAST_MCP_TOKEN=<session-token> \
 *   node scripts/fieldcast-mcp-stdio.mjs
 */

import readline from 'readline';

const args = process.argv.slice(2);
function readArg(flag) {
  const idx = args.indexOf(flag);
  return idx >= 0 && args[idx + 1] ? args[idx + 1] : null;
}

const endpointUrl = readArg('--url') || process.env.FIELDCAST_MCP_URL || 'http://127.0.0.1:3000/mcp';
const bearerToken = readArg('--token') || process.env.FIELDCAST_MCP_TOKEN || '';

// Restrict bridge strictly to loopback targets
try {
  const parsed = new URL(endpointUrl);
  const host = parsed.hostname.toLowerCase();
  if (host !== '127.0.0.1' && host !== 'localhost' && host !== '::1') {
    process.stderr.write('[fieldcast-mcp] Refusing non-loopback MCP endpoint URL.\n');
    process.exit(1);
  }
} catch {
  process.stderr.write('[fieldcast-mcp] Invalid FIELDCAST_MCP_URL.\n');
  process.exit(1);
}

let sessionId = null;

const rl = readline.createInterface({
  input: process.stdin,
  crlfDelay: Infinity,
});

rl.on('line', async (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;

  let reqObj;
  try {
    reqObj = JSON.parse(trimmed);
  } catch {
    return;
  }

  try {
    const headers = {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    };
    if (bearerToken) {
      headers.Authorization = `Bearer ${bearerToken}`;
    }
    if (sessionId) {
      headers['Mcp-Session-Id'] = sessionId;
    }

    const res = await fetch(endpointUrl, {
      method: 'POST',
      headers,
      body: JSON.stringify(reqObj),
    });

    const nextSession = res.headers.get('mcp-session-id');
    if (nextSession) sessionId = nextSession;

    if (res.status === 202) {
      return;
    }

    const text = await res.text();
    if (text.trim()) {
      process.stdout.write(`${text.trim()}\n`);
    }
  } catch (err) {
    if (reqObj && reqObj.id !== undefined) {
      const errorResp = {
        jsonrpc: '2.0',
        id: reqObj.id,
        error: {
          code: -32000,
          message: `Cannot reach Fieldcast MCP server at ${endpointUrl}: ${
            err instanceof Error ? err.message : String(err)
          }`,
        },
      };
      process.stdout.write(`${JSON.stringify(errorResp)}\n`);
    }
  }
});
