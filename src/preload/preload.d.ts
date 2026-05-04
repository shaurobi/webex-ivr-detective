/**
 * preload.ts
 *
 * Bridges the renderer (browser context) and the main process (Node.js).
 * Exposes a typed API on window.webexBridge via contextBridge.
 */
export interface CallCommand {
    type: 'make_call' | 'send_dtmf' | 'hang_up';
    number?: string;
    digits?: string;
}
export interface WebexBridge {
    getToken(): Promise<string | null>;
    getOpenAIKey(): Promise<string | null>;
    reportCallStatus(status: string): void;
    reportAudioChunk(base64: string): void;
    onCallCommand(callback: (cmd: CallCommand) => void): void;
    onTranscript(callback: (text: string) => void): void;
}
//# sourceMappingURL=preload.d.ts.map