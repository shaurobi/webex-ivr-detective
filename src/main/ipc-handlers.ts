/**
 * ipc-handlers.ts
 *
 * Bridges the renderer (Webex SDK, audio capture) and the main process
 * (call manager, MCP server, transcription).
 */

import { ipcMain, BrowserWindow } from 'electron';
import { getCallManager } from './call-manager';
import { addAudioChunk, flushTranscript } from './transcription';

export function registerIpcHandlers(getWindow: () => BrowserWindow | null): void {
  const cm = getCallManager(getWindow);

  // ── Token / credential providers ──────────────────────────────────────────

  ipcMain.handle('webex:get-token', () => process.env.WEBEX_ACCESS_TOKEN ?? null);
  ipcMain.handle('webex:get-openai-key', () => process.env.OPENAI_API_KEY ?? null);

  // ── Renderer → Main: call lifecycle events ─────────────────────────────────

  ipcMain.on('renderer:call-status', (_event, status: string) => {
    cm.setStatus(status as Parameters<typeof cm.setStatus>[0]);
  });

  // ── Renderer → Main: audio chunks (base64 encoded WebM/Opus) ──────────────

  let chunkCount = 0;

  ipcMain.on('renderer:audio-chunk', (_event, base64: string) => {
    chunkCount++;
    console.log(`[IPC] Audio chunk #${chunkCount} — ${Math.round(base64.length * 0.75)} bytes`);
    addAudioChunk(base64);

    // Attempt a transcription flush every time we receive a chunk.
    // flushTranscript is debounced internally.
    flushTranscript().then((text) => {
      if (text) {
        console.log(`[IPC] Transcription result: "${text}"`);
        cm.appendTranscript(text);
        // Push to renderer UI for live display
        const win = getWindow();
        if (win) win.webContents.send('transcript-update', text);
      } else {
        console.log('[IPC] Transcription flush returned null (silent / too short)');
      }
    }).catch((err) => {
      console.error('[IPC] Transcription error:', err);
    });
  });
}
