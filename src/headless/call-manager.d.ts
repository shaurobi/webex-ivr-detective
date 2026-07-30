/**
 * call-manager.ts (headless)
 *
 * Single source of truth for call state and the live transcript.
 * Identical in behaviour to the Electron CallManager, but transport-agnostic:
 * instead of holding an Electron BrowserWindow it is given a `sendCommand`
 * callback, which the host wires to `page.evaluate(...)` on the headless
 * Chromium page. This keeps the call state machine free of any browser or
 * Electron dependency.
 */
import { EventEmitter } from 'events';
import type { CallCommand, CallStatus, TranscriptEntry } from './types';
export type CommandSink = (cmd: CallCommand) => void | Promise<void>;
export declare class CallManager extends EventEmitter {
    private status;
    private transcript;
    private sendCommand;
    constructor(sendCommand: CommandSink);
    /** Allow the host to swap in the real command sink once the page exists. */
    setCommandSink(sink: CommandSink): void;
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
     * Waits until new transcript text arrives after the current transcript
     * length. Returns the new text, or throws on timeout / call end.
     */
    waitForSpeech(timeoutSeconds?: number): Promise<string>;
    private _waitForStatus;
}
//# sourceMappingURL=call-manager.d.ts.map