/**
 * call-manager.ts
 *
 * Single source of truth for call state and the live transcript.
 * The MCP server reads from here; IPC handlers write to here.
 */

import { EventEmitter } from 'events';
import { BrowserWindow } from 'electron';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type CallStatus = 'idle' | 'ringing' | 'connected' | 'ended' | 'error';

export interface TranscriptEntry {
  timestamp: number;
  text: string;
}

// ---------------------------------------------------------------------------
// CallManager
// ---------------------------------------------------------------------------

export class CallManager extends EventEmitter {
  private status: CallStatus = 'idle';
  private transcript: TranscriptEntry[] = [];
  private getWindow: () => BrowserWindow | null;

  constructor(getWindow: () => BrowserWindow | null) {
    super();
    this.getWindow = getWindow;
  }

  // ---------------------------------------------------------------------------
  // State accessors (used by MCP tools)
  // ---------------------------------------------------------------------------

  getStatus(): CallStatus {
    return this.status;
  }

  getTranscript(): string {
    return this.transcript.map(e => e.text).join('\n');
  }

  getTranscriptEntries(): TranscriptEntry[] {
    return [...this.transcript];
  }

  // ---------------------------------------------------------------------------
  // State mutators (called by ipc-handlers when renderer reports events)
  // ---------------------------------------------------------------------------

  setStatus(status: CallStatus): void {
    this.status = status;
    console.log(`[CallManager] Status → ${status}`);
    this.emit('status', status);
  }

  appendTranscript(text: string): void {
    const entry: TranscriptEntry = { timestamp: Date.now(), text };
    this.transcript.push(entry);
    console.log(`[CallManager] Transcript: ${text}`);
    this.emit('transcript', entry);
  }

  clearTranscript(): void {
    this.transcript = [];
  }

  // ---------------------------------------------------------------------------
  // Commands sent to the renderer (used by MCP tools)
  // ---------------------------------------------------------------------------

  async makeCall(number: string): Promise<void> {
    const win = this.getWindow();
    if (!win) throw new Error('Renderer window not available');

    this.clearTranscript();
    this.setStatus('idle');
    win.webContents.send('call-command', { type: 'make_call', number });

    // Wait until the SDK actually reports ringing or connected (not pre-set by us).
    await this._waitForStatus(['ringing', 'connected', 'error'], 30_000);
    if (this.status === 'error') throw new Error('Call failed to connect');
  }

  async sendDtmf(digits: string): Promise<void> {
    const win = this.getWindow();
    if (!win) throw new Error('Renderer window not available');
    if (this.status !== 'connected') throw new Error('No active call');

    win.webContents.send('call-command', { type: 'send_dtmf', digits });
    // DTMF is fire-and-forget
    await new Promise(r => setTimeout(r, 300));
  }

  async hangUp(): Promise<void> {
    const win = this.getWindow();
    if (!win) throw new Error('Renderer window not available');

    win.webContents.send('call-command', { type: 'hang_up' });
    this.setStatus('ended');
  }

  /**
   * Waits until new transcript text arrives after the current transcript length.
   * Returns the new text, or throws on timeout.
   */
  async waitForSpeech(timeoutSeconds: number = 15): Promise<string> {
    const startLength = this.transcript.length;

    return new Promise((resolve, reject) => {
      const cleanup = () => {
        clearTimeout(timer);
        this.off('transcript', transcriptHandler);
        this.off('status', statusHandler);
      };

      const timer = setTimeout(() => {
        cleanup();
        reject(new Error(`Timeout: no speech detected after ${timeoutSeconds}s`));
      }, timeoutSeconds * 1_000);

      const transcriptHandler = () => {
        const newEntries = this.transcript.slice(startLength);
        if (newEntries.length > 0) {
          cleanup();
          resolve(newEntries.map(e => e.text).join(' '));
        }
      };

      const statusHandler = (s: CallStatus) => {
        if (s === 'ended' || s === 'error') {
          cleanup();
          reject(new Error(`Call ${s} before speech was detected`));
        }
      };

      this.on('transcript', transcriptHandler);
      this.on('status', statusHandler);
      transcriptHandler(); // check immediately in case transcript already updated
    });
  }

  // ---------------------------------------------------------------------------
  // Internal helpers
  // ---------------------------------------------------------------------------

  private _waitForStatus(target: CallStatus[], timeoutMs: number): Promise<void> {
    if (target.includes(this.status)) return Promise.resolve();

    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.off('status', handler);
        reject(new Error(`Timeout waiting for status: ${target.join('/')}`));
      }, timeoutMs);

      const handler = (s: CallStatus) => {
        if (target.includes(s)) {
          clearTimeout(timer);
          this.off('status', handler);
          resolve();
        }
      };

      this.on('status', handler);
    });
  }
}

// ---------------------------------------------------------------------------
// Singleton
// ---------------------------------------------------------------------------

let _instance: CallManager | null = null;

export function getCallManager(getWindow?: () => BrowserWindow | null): CallManager {
  if (!_instance) {
    if (!getWindow) throw new Error('getWindow required on first call');
    _instance = new CallManager(getWindow);
  }
  return _instance;
}
