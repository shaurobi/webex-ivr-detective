/**
 * webex-calling.ts  (renderer bundle)
 *
 * Manages the Webex SDK lifecycle and exposes makeCall / sendDtmf / hangUp.
 * Runs in the Electron renderer (browser context) where window + WebRTC exist.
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
  private activeCall: unknown = null;

  constructor(accessToken: string) {
    super();
    this.accessToken = accessToken;
  }

  /** Initialise the SDK and register the first available line. */
  async start(): Promise<void> {
    this._emitStatus({ state: 'registering', message: 'Initialising Webex SDK…' });

    const webex = Webex.init({
      credentials: { access_token: this.accessToken },
    });

    // Wait for the SDK to be ready. With a personal access token the 'ready'
    // event can fire synchronously during Webex.init() — before we attach a
    // listener — so we poll as well as listen to handle both cases.
    if (!webex.ready) {
      await new Promise<void>((resolve, reject) => {
        const deadline = Date.now() + 15_000;

        const poll = setInterval(() => {
          if (webex.ready) {
            clearInterval(poll);
            resolve();
          } else if (Date.now() > deadline) {
            clearInterval(poll);
            reject(new Error('Webex auth timeout — check your WEBEX_ACCESS_TOKEN in .env'));
          }
        }, 250);

        // Also resolve immediately if the event fires
        webex.once('ready', () => { clearInterval(poll); resolve(); });
      });
    }

    // Register the core Webex device first — this populates the device URL
    // that the calling SDK uses when making API calls (e.g. POST /devices/{id}/call).
    // Without this step, device ID stays undefined and all call API calls fail.
    this._emitStatus({ state: 'registering', message: 'Registering Webex device…' });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await (webex as any).internal.device.register();

    // Explicitly connect Mercury (WebSocket) so that Mobius push events
    // (alerting, ROAP answer, etc.) are delivered via event:mobius.
    // device.register() alone doesn't guarantee Mercury is up.
    this._emitStatus({ state: 'registering', message: 'Connecting Mercury WebSocket…' });
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await (webex as any).internal.mercury.connect();
    } catch (err) {
      console.warn('[WebexCalling] Mercury connect error (may already be connected):', err);
    }

    this.callingClient = await createClient(webex, {
      logger: { level: 'warn' },
      serviceData: { indicator: 'calling' },
    });

    // Clean up stale device registrations before registering to avoid 403s.
    await this._cleanupMobiusDevices();

    const lines = (this.callingClient as { getLines(): Record<string, unknown> }).getLines();
    const lineIds = Object.keys(lines);

    if (lineIds.length === 0) {
      this._emitStatus({ state: 'error', message: 'No lines available on this account' });
      return;
    }

    const lineId = lineIds[0];
    this.line = lines[lineId];
    console.log(`[WebexCalling] Using line: ${lineId}`);

    this._attachLineEvents(this.line as { on(e: string, fn: (...a: unknown[]) => void): void });

    this._emitStatus({ state: 'registering', message: `Registering line ${lineId}…` });
    await (this.line as { register(): Promise<void> }).register();

    // register() resolves when the request is sent, but the device URL is
    // populated asynchronously. Poll until it's set before allowing calls.
    const deadline = Date.now() + 15_000;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    while (!(this.line as any).deviceUrl && !(this.line as any).mobiusDeviceId && Date.now() < deadline) {
      await new Promise(r => setTimeout(r, 300));
    }

  }

  /** Dial a PSTN number. */
  async makeCall(number: string): Promise<void> {
    if (!this.line) throw new Error('Line not registered');

    // Normalise to E.164.
    // Handles: +61431155901 (already E.164), 0431155901 (AU local), 431155901 (no prefix)
    let e164 = number.replace(/\s/g, '');
    if (e164.startsWith('00')) e164 = '+' + e164.slice(2);       // 0061... → +61...
    else if (e164.startsWith('0')) e164 = '+61' + e164.slice(1); // 04... → +614...
    else if (!e164.startsWith('+')) e164 = '+' + e164;           // add + if missing

    console.log(`[WebexCalling] Dialling ${e164}`);

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const call = (this.line as any).makeCall({
      type: 'uri',
      address: e164,
    });

    if (!call) {
      throw new Error('makeCall returned undefined — check DevTools for SDK validation errors');
    }

    this.activeCall = call;
    this._attachCallEvents(call);

    // The SDK requires a LocalMicrophoneStream wrapper, not a raw MediaStream.
    // Mute the track so we send silence (IVR testing = listen only).
    console.log('[WebexCalling] Calling dial()…');
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { LocalMicrophoneStream } = require('@webex/media-helpers');
    const rawStream = await navigator.mediaDevices.getUserMedia({ audio: true });
    rawStream.getAudioTracks().forEach((t: MediaStreamTrack) => { t.enabled = false; });
    const localAudioStream = new LocalMicrophoneStream(rawStream);
    await (call as any).dial(localAudioStream);
  }

  /** Send DTMF digits into the active call. */
  sendDtmf(digits: string): void {
    if (!this.activeCall) throw new Error('No active call');
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (this.activeCall as any).sendDigit?.(digits);
    // Some SDK versions use sendDtmf
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (this.activeCall as any).sendDtmf?.(digits);
    console.log(`[WebexCalling] Sent DTMF: ${digits}`);
  }

  /** End the active call. */
  hangUp(): void {
    if (!this.activeCall) return;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const c = this.activeCall as any;
    c.end?.();
    c.disconnect?.();
    c.hangup?.();
    this.activeCall = null;
    console.log('[WebexCalling] Call ended');
  }

  // ---------------------------------------------------------------------------
  // Private
  // ---------------------------------------------------------------------------

  private _attachLineEvents(line: { on(e: string, fn: (...a: unknown[]) => void): void }): void {
    const onRegistered = () => this._emitStatus({ state: 'registered', message: 'Line registered.' });
    const onUnregistered = () => this._emitStatus({ state: 'unregistered', message: 'Line unregistered.' });
    const onError = (err: unknown) => this._emitStatus({ state: 'error', message: err instanceof Error ? err.message : String(err) });

    // All plausible registration event name variants
    line.on('registered',         onRegistered);
    line.on('line_registered',    onRegistered);
    line.on('lineRegistered',     onRegistered);
    line.on('active',             onRegistered);
    line.on('idle',               onRegistered);  // some SDKs use idle to mean ready

    line.on('unregistered',       onUnregistered);
    line.on('line_unregistered',  onUnregistered);
    line.on('inactive',           onUnregistered);

    line.on('error',              onError);
    line.on('line_error',         onError);

    line.on('incoming_call',      () => console.log('[WebexCalling] Incoming call ignored'));
  }

  private _attachCallEvents(call: { on(e: string, fn: (...a: unknown[]) => void): void }): void {
    // Known event names — we listen to all plausible variants
    const onConnected = () => {
      console.log('[WebexCalling] ✅ Call connected');
      window.webexBridge.reportCallStatus('connected');
    };
    const onRinging = () => {
      console.log('[WebexCalling] 📞 Ringing…');
      window.webexBridge.reportCallStatus('ringing');
    };
    const onEnded = () => {
      console.log('[WebexCalling] 📵 Call ended/disconnected');
      window.webexBridge.reportCallStatus('ended');
      this.activeCall = null;
    };
    const onError = (err: unknown) => {
      console.error('[WebexCalling] ❌ Call error:', err);
      window.webexBridge.reportCallStatus('error');
      this.activeCall = null;
    };

    // SDK v3 event names (confirmed from docs)
    call.on('connect',          onConnected);   // call answered
    call.on('connected',        onConnected);   // alias
    call.on('accepted',         onConnected);

    call.on('progress',         onRinging);     // remote ringing
    call.on('ringing',          onRinging);     // alias

    call.on('disconnect',       onEnded);       // call ended
    call.on('disconnected',     onEnded);
    call.on('ended',            onEnded);
    call.on('localDisconnect',  onEnded);
    call.on('remoteDisconnect', onEnded);

    call.on('remote_media', (media: unknown) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const m = media as any;

      // SDK source (call.js:3199): emit(CALL_EVENT_KEYS.REMOTE_MEDIA, e.track)
      // Payload is a raw MediaStreamTrack; other shapes are fallbacks.
      const stream: MediaStream | null =
        m instanceof MediaStreamTrack         ? new MediaStream([m]) :
        m instanceof MediaStream              ? m :
        m?.outputStream instanceof MediaStream ? m.outputStream :
        m?.stream instanceof MediaStream      ? m.stream :
        m?.track instanceof MediaStreamTrack  ? new MediaStream([m.track]) :
        m?.getStream?.() instanceof MediaStream ? m.getStream() :
        null;

      if (stream) {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const { startCallRecording } = require('./audio-capture');
        startCallRecording(stream);
      } else {
        console.warn('[WebexCalling] remote_media: could not extract a MediaStream — audio capture skipped');
      }
    });

    call.on('error',            onError);
  }

  /**
   * Deletes stale Mobius web device registrations for this user.
   * Prevents 403 "User device limit exceeded" on line.register().
   */
  private async _cleanupMobiusDevices(): Promise<void> {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const cc = this.callingClient as any;

    // Try to find the Mobius base URL from the calling client internals
    const mobiusBase: string | undefined =
      cc?.primaryMobiusUris?.[0] ??
      cc?.mobiusUrl ??
      cc?.config?.mobiusUrl;

    if (!mobiusBase) {
      console.log('[WebexCalling] No Mobius URL found — skipping device cleanup');
      return;
    }

    // Extract just the origin (protocol + hostname) so we always build a clean path
    const origin = new URL(mobiusBase).origin;
    const listUrl = `${origin}/api/v1/calling/web/devices`;

    console.log(`[WebexCalling] Cleaning up stale devices at ${listUrl}`);

    try {
      const res = await fetch(listUrl, {
        headers: { Authorization: `Bearer ${this.accessToken}` },
      });

      if (!res.ok) {
        console.warn(`[WebexCalling] Device list returned ${res.status} — skipping cleanup`);
        return;
      }

      const body = await res.json() as { devices?: { deviceId: string }[] };
      const devices = body.devices ?? [];
      console.log(`[WebexCalling] Cleaning up ${devices.length} stale device registration(s)`);

      await Promise.allSettled(
        devices.map(d =>
          fetch(`${origin}/api/v1/calling/web/device/${d.deviceId}`, {
            method: 'DELETE',
            headers: { Authorization: `Bearer ${this.accessToken}` },
          })
        )
      );
    } catch (err) {
      console.warn('[WebexCalling] Device cleanup error:', err);
    }
  }

  private _emitStatus(status: LineStatus): void {
    console.log(`[WebexCalling] ${status.state}${status.message ? ': ' + status.message : ''}`);
    this.emit('status', status);
  }
}

// Bridge type access
declare global {
  interface Window {
    webexBridge: import('../preload/preload').WebexBridge;
  }
}
