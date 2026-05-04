/**
 * mcp-server.ts
 *
 * Simple REST API that the standalone mcp-server.js (stdio) calls into.
 * Claude desktop launches mcp-server.js which proxies here.
 *
 * Endpoints:
 *   GET  /status          → { status, transcript }
 *   GET  /transcript      → { transcript }
 *   POST /make-call       ← { number }
 *   POST /send-dtmf       ← { digits }
 *   POST /hang-up
 *   POST /wait-for-speech ← { timeout_seconds? }  (long-poll)
 */

import express from 'express';
import http from 'http';
import path from 'path';
import { BrowserWindow } from 'electron';
import { getCallManager } from './call-manager';

export async function startMcpServer(
  port: number,
  getWindow: () => BrowserWindow | null,
): Promise<void> {
  const app = express();
  app.use(express.json());

  app.use((_req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    next();
  });

  // Serve the renderer from HTTP so the Webex SDK's relative API URLs
  // resolve correctly (file:// breaks XHR to external services).
  app.use(express.static(path.join(__dirname, '../../dist/renderer')));

  // ── GET /status ────────────────────────────────────────────────────────────
  app.get('/status', (_req, res) => {
    const cm = getCallManager(getWindow);
    res.json({ status: cm.getStatus(), transcript: cm.getTranscript() });
  });

  // ── GET /transcript ────────────────────────────────────────────────────────
  app.get('/transcript', (_req, res) => {
    const cm = getCallManager(getWindow);
    res.json({ transcript: cm.getTranscript() });
  });

  // ── POST /make-call ────────────────────────────────────────────────────────
  app.post('/make-call', async (req, res) => {
    const { number } = req.body as { number: string };
    if (!number) { res.status(400).json({ error: 'number required' }); return; }

    try {
      const cm = getCallManager(getWindow);
      await cm.makeCall(number);
      res.json({ ok: true, status: cm.getStatus() });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  // ── POST /send-dtmf ────────────────────────────────────────────────────────
  app.post('/send-dtmf', async (req, res) => {
    const { digits } = req.body as { digits: string };
    if (!digits) { res.status(400).json({ error: 'digits required' }); return; }

    try {
      const cm = getCallManager(getWindow);
      await cm.sendDtmf(digits);
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  // ── POST /hang-up ──────────────────────────────────────────────────────────
  app.post('/hang-up', async (_req, res) => {
    try {
      const cm = getCallManager(getWindow);
      await cm.hangUp();
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  // ── POST /wait-for-speech ──────────────────────────────────────────────────
  app.post('/wait-for-speech', async (req, res) => {
    const timeout = (req.body as { timeout_seconds?: number }).timeout_seconds ?? 15;
    try {
      const cm = getCallManager(getWindow);
      const text = await cm.waitForSpeech(timeout);
      res.json({ text });
    } catch (err) {
      res.status(408).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  await new Promise<void>((resolve) => {
    http.createServer(app).listen(port, '127.0.0.1', resolve);
  });
}
