#!/usr/bin/env node
/**
 * mcp-server.js  —  Stdio MCP server for the Webex IVR Agent
 *
 * Claude desktop launches this script directly.  It proxies MCP tool calls
 * to the Electron app's REST API running on localhost:3282.
 *
 * Prerequisites: the Electron app must be running first (npm start).
 */

'use strict';

const http = require('http');

const BASE_URL = process.env.WEBEX_AGENT_URL || 'http://127.0.0.1:3282';

// ---------------------------------------------------------------------------
// Tool definitions (shown to Claude)
// ---------------------------------------------------------------------------

const TOOLS = [
  {
    name: 'make_call',
    description:
      'Dial a PSTN phone number via Webex Calling and wait until the call is connected. ' +
      'Australian numbers starting with 0 are automatically normalised to E.164 (+61...). ' +
      'After this returns, always call wait_for_speech immediately to capture the opening prompt. ' +
      'To explore a different IVR branch, hang_up the current call and call make_call again — ' +
      'there is no "go back" on a live call.',
    inputSchema: {
      type: 'object',
      properties: {
        number: {
          type: 'string',
          description: 'Phone number. Accepts E.164 (+61...), Australian local (04..., 03...), or international formats.',
        },
      },
      required: ['number'],
    },
  },
  {
    name: 'wait_for_speech',
    description:
      'Block until the IVR speaks and return a transcription of what it said. ' +
      'Call this after make_call and after every send_dtmf. ' +
      'TIMING IS CRITICAL: IVRs typically allow only 5-10 seconds of silence before timing out or repeating. ' +
      'Call send_dtmf immediately after this returns — do not pause or reflect first. ' +
      'If the IVR is still speaking (prompt continues past a chunk boundary), call wait_for_speech again. ' +
      'Throws an error if the call ends or the timeout elapses with no speech.',
    inputSchema: {
      type: 'object',
      properties: {
        timeout_seconds: {
          type: 'number',
          description: 'Max seconds to wait for speech before giving up (default 15). Use 20-30 for slow IVRs.',
        },
      },
    },
  },
  {
    name: 'send_dtmf',
    description:
      'Send DTMF touch-tone digits into the active call to select an IVR menu option. ' +
      'Must be called immediately after wait_for_speech returns — do not delay. ' +
      'IVRs typically wait 5-10 seconds for input; any processing delay on your side eats into that window. ' +
      'You can send a single digit ("1") or a sequence ("12#"). ' +
      'After sending, always call wait_for_speech to hear the IVR\'s response before sending more digits.',
    inputSchema: {
      type: 'object',
      properties: {
        digits: {
          type: 'string',
          description: 'One or more digits to send. Valid characters: 0-9, *, #',
        },
      },
      required: ['digits'],
    },
  },
  {
    name: 'get_transcript',
    description:
      'Return the full transcript of everything the IVR has said on the current call, in order. ' +
      'Use this to review the complete conversation after navigating a branch, before hanging up to explore the next one.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'get_call_status',
    description:
      'Return the current call status: idle | ringing | connected | ended | error. ' +
      'Use this to confirm a call is still active before sending DTMF, or to detect unexpected disconnections.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'hang_up',
    description:
      'End the current call. ' +
      'Use this when you have finished exploring a branch and need to redial to explore a different path. ' +
      'Always hang up cleanly rather than abandoning the call.',
    inputSchema: { type: 'object', properties: {} },
  },
];

// ---------------------------------------------------------------------------
// HTTP helper
// ---------------------------------------------------------------------------

function request(method, path, body) {
  return new Promise((resolve, reject) => {
    const payload = body ? JSON.stringify(body) : null;
    const options = {
      hostname: '127.0.0.1',
      port: 3282,
      path,
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(payload ? { 'Content-Length': Buffer.byteLength(payload) } : {}),
      },
    };

    const req = http.request(options, (res) => {
      let data = '';
      res.on('data', (chunk) => (data += chunk));
      res.on('end', () => {
        try {
          resolve(JSON.parse(data));
        } catch {
          resolve({ raw: data });
        }
      });
    });

    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

// ---------------------------------------------------------------------------
// Tool dispatch
// ---------------------------------------------------------------------------

async function callTool(name, args) {
  switch (name) {
    case 'make_call': {
      const result = await request('POST', '/make-call', { number: args.number });
      if (result.error) throw new Error(result.error);
      return `Call to ${args.number} connected successfully.`;
    }

    case 'wait_for_speech': {
      const timeout = args.timeout_seconds ?? 30;
      const result = await request('POST', '/wait-for-speech', { timeout_seconds: timeout });
      if (result.error) throw new Error(result.error);
      return result.text || '(silence)';
    }

    case 'send_dtmf': {
      const result = await request('POST', '/send-dtmf', { digits: args.digits });
      if (result.error) throw new Error(result.error);
      return `Sent: ${args.digits}`;
    }

    case 'get_transcript': {
      const result = await request('GET', '/transcript', null);
      return result.transcript || '(no transcript yet)';
    }

    case 'get_call_status': {
      const result = await request('GET', '/status', null);
      return result.status;
    }

    case 'hang_up': {
      const result = await request('POST', '/hang-up', {});
      if (result.error) throw new Error(result.error);
      return 'Call ended.';
    }

    default:
      throw new Error(`Unknown tool: ${name}`);
  }
}

// ---------------------------------------------------------------------------
// MCP stdio transport (newline-delimited JSON-RPC 2.0)
// ---------------------------------------------------------------------------

function respond(id, result) {
  const msg = JSON.stringify({ jsonrpc: '2.0', id, result });
  process.stdout.write(msg + '\n');
}

function error(id, message) {
  const msg = JSON.stringify({
    jsonrpc: '2.0',
    id,
    error: { code: -32603, message },
  });
  process.stdout.write(msg + '\n');
}

async function handle(msg) {
  const { id, method, params } = msg;

  try {
    if (method === 'initialize') {
      respond(id, {
        protocolVersion: '2024-11-05',
        capabilities: { tools: {} },
        serverInfo: { name: 'webex-ivr-agent', version: '1.0.0' },
      });

    } else if (method === 'notifications/initialized') {
      // No response needed

    } else if (method === 'tools/list') {
      respond(id, { tools: TOOLS });

    } else if (method === 'tools/call') {
      const { name, arguments: args = {} } = params;
      const text = await callTool(name, args);
      respond(id, { content: [{ type: 'text', text }] });

    } else if (method === 'ping') {
      respond(id, {});

    } else {
      error(id, `Method not supported: ${method}`);
    }
  } catch (err) {
    error(id, err instanceof Error ? err.message : String(err));
  }
}

// ---------------------------------------------------------------------------
// Read stdin line by line
// ---------------------------------------------------------------------------

process.stdin.setEncoding('utf8');
let buffer = '';

process.stdin.on('data', (chunk) => {
  buffer += chunk;
  const lines = buffer.split('\n');
  buffer = lines.pop() ?? '';
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      handle(JSON.parse(trimmed));
    } catch (err) {
      process.stderr.write(`[MCP] Parse error: ${err}\n`);
    }
  }
});

process.stdin.on('end', () => process.exit(0));
process.stderr.write('[MCP] Webex IVR Agent ready — waiting for Claude\n');
