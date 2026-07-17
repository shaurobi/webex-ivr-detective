/**
 * rest-server.ts (headless)
 *
 * Express REST API that the stdio MCP proxy (mcp-server.js) calls into, plus
 * static hosting of the headless renderer bundle. Same endpoints and shapes as
 * the Electron build's mcp-server.ts, minus any Electron dependency.
 *
 * Endpoints:
 *   GET  /status          → { status, transcript }
 *   GET  /transcript      → { transcript }
 *   GET  /ready           → { ready }         (line registered?)
 *   POST /make-call       ← { number }
 *   POST /send-dtmf       ← { digits }
 *   POST /hang-up
 *   POST /wait-for-speech ← { timeout_seconds? }  (long-poll)
 */

import express from 'express';
import http from 'http';
import type { CallManager } from './call-manager';

export interface RestServerHandle {
  server: http.Server;
  /** Set by the host once the Webex line has registered. */
  setReady: (ready: boolean) => void;
}

export async function startRestServer(
  port: number,
  cm: CallManager,
  rendererDir: string,
): Promise<RestServerHandle> {
  const app = express();
  app.use(express.json({ limit: '25mb' }));

  app.use((_req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    next();
  });

  // Serve the renderer from HTTP so the Webex SDK's relative API URLs resolve
  // correctly (file:// breaks XHR to external services).
  app.use(express.static(rendererDir));

  let ready = false;

  app.get('/ready', (_req, res) => {
    res.json({ ready });
  });

  app.get('/status', (_req, res) => {
    res.json({ status: cm.getStatus(), transcript: cm.getTranscript() });
  });

  app.get('/transcript', (_req, res) => {
    res.json({ transcript: cm.getTranscript() });
  });

  app.post('/make-call', async (req, res) => {
    const { number } = req.body as { number?: string };
    if (!number) { res.status(400).json({ error: 'number required' }); return; }
    try {
      await cm.makeCall(number);
      res.json({ ok: true, status: cm.getStatus() });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post('/send-dtmf', async (req, res) => {
    const { digits } = req.body as { digits?: string };
    if (!digits) { res.status(400).json({ error: 'digits required' }); return; }
    try {
      await cm.sendDtmf(digits);
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post('/hang-up', async (_req, res) => {
    try {
      await cm.hangUp();
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post('/wait-for-speech', async (req, res) => {
    const timeout = (req.body as { timeout_seconds?: number }).timeout_seconds ?? 15;
    try {
      const text = await cm.waitForSpeech(timeout);
      res.json({ text });
    } catch (err) {
      res.status(408).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  const server = await new Promise<http.Server>((resolve) => {
    const s = http.createServer(app).listen(port, '127.0.0.1', () => resolve(s));
  });

  return { server, setReady: (v: boolean) => { ready = v; } };
}
