/**
 * webex-calling.ts  (preload bundle)
 *
 * Compiled as CommonJS by tsconfig.preload.json, so Node.js require() works.
 * Runs inside the renderer process, so browser globals like `window` exist too.
 * That dual access is exactly what the Webex SDK needs.
 */

import { EventEmitter } from 'events';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const Webex = require('webex');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { createClient } = require('@webex/calling');

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface LineStatus {
  state: 'idle' | 'registering' | 'registered' | 'unregistered' | 'error';
  message?: string;
  info?: unknown;
}

export declare interface WebexCallingService {
  on(event: 'status', listener: (status: LineStatus) => void): this;
  emit(event: 'status', status: LineStatus): boolean;
}

// ---------------------------------------------------------------------------
// Service
// ---------------------------------------------------------------------------

export class WebexCallingService extends EventEmitter {
  private accessToken: string;
  private callingClient: unknown = null;
  private line: unknown = null;

  constructor(accessToken: string) {
    super();
    this.accessToken = accessToken;
  }

  async start(): Promise<void> {
    this._emitStatus({ state: 'registering', message: 'Initialising Webex SDK…' });

    const webex = Webex.init({
      credentials: { access_token: this.accessToken },
    });

    this.callingClient = await createClient(webex, {
      logger: { level: 'info' },
      serviceData: { indicator: 'calling', domain: '' },
    }) as Record<string, unknown>;

    const lines = (this.callingClient as { getLines(): Record<string, unknown> }).getLines();
    const lineIds = Object.keys(lines);

    if (lineIds.length === 0) {
      const msg = 'No lines available for this Webex account.';
      console.error('[WebexCalling]', msg);
      this._emitStatus({ state: 'error', message: msg });
      return;
    }

    const lineId = lineIds[0];
    this.line = lines[lineId];
    console.log(`[WebexCalling] Using line: ${lineId}`);

    this._attachLineEvents(this.line as { on(e: string, fn: (...a: unknown[]) => void): void });

    this._emitStatus({ state: 'registering', message: `Registering line ${lineId}…` });
    await (this.line as { register(): Promise<void> }).register();
  }

  async stop(): Promise<void> {
    if (this.line) {
      try { await (this.line as { deregister(): Promise<void> }).deregister(); }
      catch (err) { console.warn('[WebexCalling] deregister error:', err); }
    }
    this._emitStatus({ state: 'unregistered', message: 'Stopped.' });
  }

  private _attachLineEvents(line: { on(e: string, fn: (...a: unknown[]) => void): void }): void {
    line.on('registered',    (info) => this._emitStatus({ state: 'registered',    message: 'Line registered successfully.', info }));
    line.on('unregistered',  (info) => this._emitStatus({ state: 'unregistered',  message: 'Line unregistered.',            info }));
    line.on('error',         (err)  => this._emitStatus({ state: 'error', message: err instanceof Error ? err.message : String(err), info: err }));
    line.on('incoming_call', (call) => console.log('[WebexCalling] Incoming call:', call));
  }

  private _emitStatus(status: LineStatus): void {
    console.log(`[WebexCalling] ${status.state}${status.message ? ': ' + status.message : ''}`);
    this.emit('status', status);
  }
}
