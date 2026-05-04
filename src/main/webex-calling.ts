/**
 * webex-calling.ts
 * Initialises the @webex/calling SDK, creates a CallingClient,
 * retrieves the first available line, registers it, and wires up
 * event listeners that emit typed events to the rest of the app.
 */

import { EventEmitter } from 'events';

// The webex package ships a UMD bundle; use the default export.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const Webex = require('webex');

// @webex/calling uses named exports.
// createClient returns a CallingClient; the exact shape depends on SDK version.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { createClient } = require('@webex/calling');

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface LineStatus {
  state: 'idle' | 'registering' | 'registered' | 'unregistered' | 'error';
  message?: string;
  // Raw info forwarded from the SDK event payload, if any.
  info?: unknown;
}

export declare interface WebexCallingService {
  on(event: 'status', listener: (status: LineStatus) => void): this;
  emit(event: 'status', status: LineStatus): boolean;
}

// ---------------------------------------------------------------------------
// Service class
// ---------------------------------------------------------------------------

export class WebexCallingService extends EventEmitter {
  private accessToken: string;
  // Typed loosely because the SDK does not yet ship authoritative .d.ts files.
  private callingClient: unknown = null;
  private line: unknown = null;

  constructor(accessToken: string) {
    super();
    this.accessToken = accessToken;
  }

  /** Initialise Webex, create the CallingClient, and register the first line. */
  async start(): Promise<void> {
    this._emitStatus({ state: 'registering', message: 'Initialising Webex SDK…' });

    // 1. Bootstrap the core Webex SDK with the personal access token.
    const webex = Webex.init({
      credentials: {
        access_token: this.accessToken,
      },
    });

    // 2. Create the CallingClient.
    //    serviceData.indicator can be 'calling' or 'contactcenter'.
    //    Adjust logger level as needed ('debug' | 'info' | 'warn' | 'error').
    this.callingClient = await createClient(webex, {
      logger: { level: 'info' },
      serviceData: {
        indicator: 'calling',
        domain: '',
      },
    }) as Record<string, unknown>;

    // 3. Retrieve available lines.
    //    getLines() returns a Record<lineId, LineObject>.
    const lines = (this.callingClient as { getLines(): Record<string, unknown> }).getLines();
    const lineIds = Object.keys(lines);

    if (lineIds.length === 0) {
      const msg = 'No lines available for this Webex account.';
      console.error('[WebexCalling]', msg);
      this._emitStatus({ state: 'error', message: msg });
      return;
    }

    const lineId = lineIds[0];
    this.line = lines[lineId] as Record<string, unknown>;
    console.log(`[WebexCalling] Using line: ${lineId}`);

    // 4. Attach event listeners before calling register().
    this._attachLineEvents(this.line as {
      on(event: string, listener: (...args: unknown[]) => void): void;
    });

    // 5. Register the line with Webex infrastructure.
    this._emitStatus({ state: 'registering', message: `Registering line ${lineId}…` });
    await (this.line as { register(): Promise<void> }).register();
  }

  /** Deregister and clean up. */
  async stop(): Promise<void> {
    if (this.line) {
      try {
        await (this.line as { deregister(): Promise<void> }).deregister();
      } catch (err) {
        console.warn('[WebexCalling] Error during deregister:', err);
      }
    }
    this._emitStatus({ state: 'unregistered', message: 'Stopped.' });
  }

  // ---------------------------------------------------------------------------
  // Private helpers
  // ---------------------------------------------------------------------------

  private _attachLineEvents(line: { on(event: string, listener: (...args: unknown[]) => void): void }): void {
    // Event names are defined in SDK as LineEvent enum values.
    // Common values: 'registered', 'unregistered', 'error', 'incoming_call'.

    line.on('registered', (info: unknown) => {
      console.log('[WebexCalling] Line registered:', info);
      this._emitStatus({ state: 'registered', message: 'Line registered successfully.', info });
    });

    line.on('unregistered', (info: unknown) => {
      console.log('[WebexCalling] Line unregistered:', info);
      this._emitStatus({ state: 'unregistered', message: 'Line unregistered.', info });
    });

    line.on('error', (err: unknown) => {
      console.error('[WebexCalling] Line error:', err);
      this._emitStatus({
        state: 'error',
        message: err instanceof Error ? err.message : String(err),
        info: err,
      });
    });

    // Optional: log incoming call events at the line level.
    line.on('incoming_call', (call: unknown) => {
      console.log('[WebexCalling] Incoming call:', call);
    });
  }

  private _emitStatus(status: LineStatus): void {
    console.log(`[WebexCalling] Status → ${status.state}${status.message ? ': ' + status.message : ''}`);
    this.emit('status', status);
  }
}
