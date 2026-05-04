/**
 * call-manager.ts
 *
 * Single source of truth for call state and the live transcript.
 * The MCP server reads from here; IPC handlers write to here.
 */
import { EventEmitter } from 'events';
import { BrowserWindow } from 'electron';
export type CallStatus = 'idle' | 'ringing' | 'connected' | 'ended' | 'error';
export interface TranscriptEntry {
    timestamp: number;
    text: string;
}
export declare class CallManager extends EventEmitter {
    private status;
    private transcript;
    private getWindow;
    constructor(getWindow: () => BrowserWindow | null);
    getStatus(): CallStatus;
    getTranscript(): string;
    getTranscriptEntries(): TranscriptEntry[];
    setStatus(status: CallStatus): void;
    appendTranscript(text: string): void;
    clearTranscript(): void;
    makeCall(number: string): Promise<void>;
    sendDtmf(digits: string): Promise<void>;
    hangUp(): Promise<void>;
    /**
     * Waits until new transcript text arrives after the current transcript length.
     * Returns the new text, or throws on timeout.
     */
    waitForSpeech(timeoutSeconds?: number): Promise<string>;
    private _waitForStatus;
}
export declare function getCallManager(getWindow?: () => BrowserWindow | null): CallManager;
//# sourceMappingURL=call-manager.d.ts.map