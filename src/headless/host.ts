/**
 * host.ts — headless host process (no Electron).
 *
 * Replaces the Electron main process. Responsibilities:
 *   1. Serve the renderer bundle + REST API (Express) — same contract the
 *      stdio MCP proxy (mcp-server.js) already speaks.
 *   2. Launch headless Chromium (Playwright) and load that renderer, which
 *      runs the browser-only Webex Calling SDK and captures call audio.
 *   3. Bridge page ↔ host using Playwright's exposeFunction / page.evaluate,
 *      standing in for the Electron IPC + preload bridge.
 *
 * The Webex SDK is a browser WebRTC SDK, so "headless" here means a real
 * Chromium engine with no visible window — not pure Node. Chromium's fake
 * media device satisfies getUserMedia; remote call audio is still captured
 * via the Web Audio graph exactly as in the Electron build.
 */

import path from 'path';
import dotenv from 'dotenv';
import { chromium, type Browser, type Page } from 'playwright';

import { CallManager } from './call-manager';
import { startRestServer } from './rest-server';
import { addAudioChunk, flushTranscript } from './transcription';
import type { CallCommand, CallStatus } from './types';

dotenv.config();

const PORT = parseInt(process.env.MCP_PORT ?? '3282', 10);
const BASE_URL = `http://localhost:${PORT}`;
const RENDERER_DIR = path.resolve(__dirname, '../headless-renderer');
const REGISTRATION_TIMEOUT_MS = 45_000;

async function main(): Promise<void> {
  if (!process.env.WEBEX_ACCESS_TOKEN) {
    console.error('[Host] WEBEX_ACCESS_TOKEN is not set — aborting.');
    process.exit(1);
  }
  if (!process.env.OPENAI_API_KEY) {
    console.warn('[Host] OPENAI_API_KEY is not set — transcription will fail.');
  }

  // The command sink starts as a stub; it is replaced once the page exists.
  const cm = new CallManager(() => {
    throw new Error('Browser page not ready yet');
  });

  const rest = await startRestServer(PORT, cm, RENDERER_DIR);
  console.log(`[Host] REST + renderer serving on ${BASE_URL}`);

  const browser = await launchBrowser();
  const context = await browser.newContext({ permissions: ['microphone'] });
  const page = await context.newPage();

  // page → host bindings (replaces Electron IPC renderer→main).
  await page.exposeFunction('__ivrGetToken', () => process.env.WEBEX_ACCESS_TOKEN ?? null);

  await page.exposeFunction('__ivrReportStatus', (status: string) => {
    cm.setStatus(status as CallStatus);
  });

  await page.exposeFunction('__ivrReportAudio', async (base64: string) => {
    addAudioChunk(base64);
    try {
      const text = await flushTranscript();
      if (text) cm.appendTranscript(text);
    } catch (err) {
      console.error('[Host] Transcription flush error:', err);
    }
  });

  // host → page command sink (replaces Electron main→renderer send).
  cm.setCommandSink((cmd: CallCommand) =>
    page.evaluate((c) => window.__ivrDispatchCommand?.(c), cmd),
  );

  // Surface page console + errors on the host's stdout for debugging.
  page.on('console', (m) => console.log(`[renderer:${m.type()}] ${m.text()}`));
  page.on('pageerror', (e) => console.error('[renderer:pageerror]', e.message));

  console.log('[Host] Loading renderer + initialising Webex SDK…');
  await page.goto(BASE_URL, { waitUntil: 'domcontentloaded' });

  await waitForRegistration(page, rest.setReady);

  console.log('[Host] Ready. MCP proxy can now connect via mcp-server.js.');

  const shutdown = async (signal: string) => {
    console.log(`[Host] ${signal} — shutting down.`);
    rest.setReady(false);
    try { await browser.close(); } catch { /* ignore */ }
    rest.server.close();
    process.exit(0);
  };
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

async function launchBrowser(): Promise<Browser> {
  return chromium.launch({
    headless: true,
    args: [
      // Give getUserMedia a synthetic mic (we mute it — IVR testing is
      // listen-only) and auto-grant the permission prompt.
      '--use-fake-device-for-media-stream',
      '--use-fake-ui-for-media-stream',
      // AudioContext must run without a user gesture in an unattended page.
      '--autoplay-policy=no-user-gesture-required',
      // Required to run Chromium as root inside a container.
      '--no-sandbox',
    ],
  });
}

/**
 * Wait until the renderer's status badge shows the line as registered. The
 * badge class is set by the existing renderer (`badge registered`), so no
 * renderer change is needed to observe readiness.
 */
async function waitForRegistration(page: Page, setReady: (v: boolean) => void): Promise<void> {
  try {
    await page.waitForFunction(
      () => document.getElementById('status-badge')?.classList.contains('registered') ?? false,
      undefined,
      { timeout: REGISTRATION_TIMEOUT_MS },
    );
    setReady(true);
    console.log('[Host] Webex line registered ✓');
  } catch {
    console.warn(
      `[Host] Line not registered within ${REGISTRATION_TIMEOUT_MS / 1000}s. ` +
      'Check WEBEX_ACCESS_TOKEN validity and that a Calling + PSTN licence is assigned. ' +
      'Calls will be attempted anyway.',
    );
    setReady(true);
  }
}

// Bridge globals installed by the headless renderer entry.
declare global {
  interface Window {
    __ivrDispatchCommand?: (cmd: CallCommand) => void;
  }
}

main().catch((err) => {
  console.error('[Host] Fatal:', err);
  process.exit(1);
});
