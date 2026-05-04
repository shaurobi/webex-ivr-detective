"use strict";
/**
 * webex-calling.ts
 * Initialises the @webex/calling SDK, creates a CallingClient,
 * retrieves the first available line, registers it, and wires up
 * event listeners that emit typed events to the rest of the app.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.WebexCallingService = void 0;
const events_1 = require("events");
// The webex package ships a UMD bundle; use the default export.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const Webex = require('webex');
// @webex/calling uses named exports.
// createClient returns a CallingClient; the exact shape depends on SDK version.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { createClient } = require('@webex/calling');
// ---------------------------------------------------------------------------
// Service class
// ---------------------------------------------------------------------------
class WebexCallingService extends events_1.EventEmitter {
    constructor(accessToken) {
        super();
        // Typed loosely because the SDK does not yet ship authoritative .d.ts files.
        this.callingClient = null;
        this.line = null;
        this.accessToken = accessToken;
    }
    /** Initialise Webex, create the CallingClient, and register the first line. */
    async start() {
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
        });
        // 3. Retrieve available lines.
        //    getLines() returns a Record<lineId, LineObject>.
        const lines = this.callingClient.getLines();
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
        // 4. Attach event listeners before calling register().
        this._attachLineEvents(this.line);
        // 5. Register the line with Webex infrastructure.
        this._emitStatus({ state: 'registering', message: `Registering line ${lineId}…` });
        await this.line.register();
    }
    /** Deregister and clean up. */
    async stop() {
        if (this.line) {
            try {
                await this.line.deregister();
            }
            catch (err) {
                console.warn('[WebexCalling] Error during deregister:', err);
            }
        }
        this._emitStatus({ state: 'unregistered', message: 'Stopped.' });
    }
    // ---------------------------------------------------------------------------
    // Private helpers
    // ---------------------------------------------------------------------------
    _attachLineEvents(line) {
        // Event names are defined in SDK as LineEvent enum values.
        // Common values: 'registered', 'unregistered', 'error', 'incoming_call'.
        line.on('registered', (info) => {
            console.log('[WebexCalling] Line registered:', info);
            this._emitStatus({ state: 'registered', message: 'Line registered successfully.', info });
        });
        line.on('unregistered', (info) => {
            console.log('[WebexCalling] Line unregistered:', info);
            this._emitStatus({ state: 'unregistered', message: 'Line unregistered.', info });
        });
        line.on('error', (err) => {
            console.error('[WebexCalling] Line error:', err);
            this._emitStatus({
                state: 'error',
                message: err instanceof Error ? err.message : String(err),
                info: err,
            });
        });
        // Optional: log incoming call events at the line level.
        line.on('incoming_call', (call) => {
            console.log('[WebexCalling] Incoming call:', call);
        });
    }
    _emitStatus(status) {
        console.log(`[WebexCalling] Status → ${status.state}${status.message ? ': ' + status.message : ''}`);
        this.emit('status', status);
    }
}
exports.WebexCallingService = WebexCallingService;
//# sourceMappingURL=webex-calling.js.map