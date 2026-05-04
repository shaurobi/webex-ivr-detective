/**
 * index.ts — Renderer entry point.
 *
 * 1. Hooks RTCPeerConnection BEFORE anything else (before the Webex SDK loads).
 * 2. Initialises the Webex SDK and registers the line.
 * 3. Listens for call commands from the main process (via IPC / contextBridge).
 * 4. Displays live status + transcript in the UI so you can watch what's happening.
 */

import type { WebexBridge, CallCommand } from '../preload/preload';
import { WebexCallingService } from './webex-calling';
import { hookRTCPeerConnection, stopRecording } from './audio-capture';
import './styles.css';

// Hook RTCPeerConnection first — must happen before any SDK code runs.
hookRTCPeerConnection();

declare global {
  interface Window { webexBridge: WebexBridge; }
}

// ---------------------------------------------------------------------------
// DOM
// ---------------------------------------------------------------------------

const badge         = document.getElementById('status-badge')   as HTMLDivElement;
const statusMessage = document.getElementById('status-message') as HTMLParagraphElement;
const eventLog      = document.getElementById('event-log')      as HTMLUListElement;
const transcriptEl  = document.getElementById('transcript')     as HTMLPreElement;
const btnRegister   = document.getElementById('btn-register')   as HTMLButtonElement;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

type BadgeState = 'idle' | 'registering' | 'registered' | 'unregistered' | 'error' | 'ringing' | 'connected' | 'ended';

function updateBadge(state: BadgeState, message?: string): void {
  badge.className   = `badge ${state}`;
  badge.textContent = state.charAt(0).toUpperCase() + state.slice(1);
  if (message) statusMessage.textContent = message;
}

function log(text: string): void {
  const li = document.createElement('li');
  li.textContent = `[${new Date().toLocaleTimeString()}] ${text}`;
  eventLog.prepend(li);
  while (eventLog.children.length > 200) eventLog.removeChild(eventLog.lastChild!);
}

function appendTranscript(text: string): void {
  transcriptEl.textContent = (transcriptEl.textContent ?? '') + text + '\n';
  transcriptEl.scrollTop = transcriptEl.scrollHeight;
}

// ---------------------------------------------------------------------------
// Webex service
// ---------------------------------------------------------------------------

let callingService: WebexCallingService | null = null;

async function initWebex(): Promise<void> {
  const token = await window.webexBridge.getToken();
  if (!token) {
    updateBadge('error', 'WEBEX_ACCESS_TOKEN not set in .env');
    log('Error: no Webex access token');
    return;
  }

  callingService = new WebexCallingService(token);
  callingService.on('status', (s) => {
    updateBadge(s.state as BadgeState, s.message);
    log(`${s.state}${s.message ? ' — ' + s.message : ''}`);
  });

  log('Initialising Webex Calling SDK…');
  updateBadge('registering', 'Connecting…');

  try {
    await callingService.start();
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    updateBadge('error', msg);
    log(`Error: ${msg}`);
  }
}

// ---------------------------------------------------------------------------
// Command handler (MCP → main → renderer via IPC)
// ---------------------------------------------------------------------------

function handleCommand(cmd: CallCommand): void {
  log(`Command received: ${cmd.type}`);

  if (!callingService) {
    log('Error: Webex service not initialised');
    window.webexBridge.reportCallStatus('error');
    return;
  }

  try {
    switch (cmd.type) {
      case 'make_call':
        transcriptEl.textContent = ''; // clear transcript for new call
        callingService.makeCall(cmd.number!);
        break;

      case 'send_dtmf':
        callingService.sendDtmf(cmd.digits!);
        log(`DTMF sent: ${cmd.digits}`);
        break;

      case 'hang_up':
        callingService.hangUp();
        stopRecording();
        updateBadge('idle', 'Call ended');
        log('Call ended');
        break;
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    log(`Command error: ${msg}`);
    window.webexBridge.reportCallStatus('error');
  }
}

// ---------------------------------------------------------------------------
// Init
// ---------------------------------------------------------------------------

async function init(): Promise<void> {
  window.webexBridge.onCallCommand(handleCommand);

  // Live transcript pushed from main process after each Whisper chunk
  window.webexBridge.onTranscript((text) => {
    appendTranscript(text);
    log(`Transcript: ${text.substring(0, 60)}${text.length > 60 ? '…' : ''}`);
  });

  btnRegister.addEventListener('click', () => initWebex());

  await initWebex();
}

init().catch((err) => {
  const msg = err instanceof Error ? err.message : String(err);
  console.error('[Renderer] Init error:', err);
  log(`Init error: ${msg}`);
});
