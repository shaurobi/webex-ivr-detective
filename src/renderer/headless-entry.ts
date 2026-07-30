/**
 * headless-entry.ts — renderer entry for the headless (Playwright) build.
 *
 * The Electron build injects `window.webexBridge` via a preload script over
 * IPC. Headless Chromium has no preload/IPC, so this entry installs an
 * equivalent bridge backed by Playwright:
 *   - page → host  : functions the host registered with page.exposeFunction
 *                    (`__ivrGetToken`, `__ivrReportStatus`, `__ivrReportAudio`).
 *   - host → page  : the host calls `window.__ivrDispatchCommand(cmd)` via
 *                    page.evaluate; we store the renderer's command handler there.
 *
 * Once the shim is in place we boot the *unmodified* renderer (`./index`),
 * which then drives the Webex SDK and audio capture exactly as under Electron.
 */

import type { WebexBridge, CallCommand } from '../preload/preload';

declare global {
  interface Window {
    webexBridge: WebexBridge;
    // Installed by the host via page.exposeFunction.
    __ivrGetToken: () => Promise<string | null>;
    __ivrReportStatus: (status: string) => Promise<void>;
    __ivrReportAudio: (base64: string) => Promise<void>;
    // Consumed by the host via page.evaluate.
    __ivrDispatchCommand?: (cmd: CallCommand) => void;
    __ivrOnTranscript?: (text: string) => void;
  }
}

const bridge: WebexBridge = {
  getToken: () => window.__ivrGetToken(),

  // Transcription runs host-side in the headless build, so the renderer never
  // needs the OpenAI key.
  getOpenAIKey: async () => null,

  reportCallStatus: (status: string) => {
    void window.__ivrReportStatus(status);
  },

  reportAudioChunk: (base64: string) => {
    void window.__ivrReportAudio(base64);
  },

  onCallCommand: (callback: (cmd: CallCommand) => void) => {
    window.__ivrDispatchCommand = callback;
  },

  onTranscript: (callback: (text: string) => void) => {
    window.__ivrOnTranscript = callback;
  },
};

window.webexBridge = bridge;

// Boot the existing renderer only after the shim exists, so its top-level
// init() sees a fully-wired window.webexBridge.
void import('./index');
