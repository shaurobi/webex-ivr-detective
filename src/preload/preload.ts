/**
 * preload.ts
 *
 * Bridges the renderer (browser context) and the main process (Node.js).
 * Exposes a typed API on window.webexBridge via contextBridge.
 */

import { contextBridge, ipcRenderer } from 'electron';

// ---------------------------------------------------------------------------
// Bridge type (imported as a type-only reference in the renderer)
// ---------------------------------------------------------------------------

export interface CallCommand {
  type: 'make_call' | 'send_dtmf' | 'hang_up';
  number?: string;
  digits?: string;
}

export interface WebexBridge {
  // Credentials
  getToken(): Promise<string | null>;
  getOpenAIKey(): Promise<string | null>;

  // Renderer → Main: status + audio
  reportCallStatus(status: string): void;
  reportAudioChunk(base64: string): void;

  // Main → Renderer: call commands
  onCallCommand(callback: (cmd: CallCommand) => void): void;

  // Main → Renderer: live transcript updates
  onTranscript(callback: (text: string) => void): void;
}

// ---------------------------------------------------------------------------
// Implementation
// ---------------------------------------------------------------------------

contextBridge.exposeInMainWorld('webexBridge', {
  getToken(): Promise<string | null> {
    return ipcRenderer.invoke('webex:get-token');
  },

  getOpenAIKey(): Promise<string | null> {
    return ipcRenderer.invoke('webex:get-openai-key');
  },

  reportCallStatus(status: string): void {
    ipcRenderer.send('renderer:call-status', status);
  },

  reportAudioChunk(base64: string): void {
    ipcRenderer.send('renderer:audio-chunk', base64);
  },

  onCallCommand(callback: (cmd: CallCommand) => void): void {
    ipcRenderer.on('call-command', (_event, cmd: CallCommand) => {
      callback(cmd);
    });
  },

  onTranscript(callback: (text: string) => void): void {
    ipcRenderer.on('transcript-update', (_event, text: string) => {
      callback(text);
    });
  },
} satisfies WebexBridge);
