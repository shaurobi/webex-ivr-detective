/**
 * webex-calling.ts  (renderer bundle)
 *
 * Manages the Webex SDK lifecycle and exposes makeCall / sendDtmf / hangUp.
 * Runs in the Electron renderer (browser context) where window + WebRTC exist.
 */
import { EventEmitter } from 'events';
export interface LineStatus {
    state: 'idle' | 'registering' | 'registered' | 'unregistered' | 'error';
    message?: string;
}
export declare interface WebexCallingService {
    on(event: 'status', listener: (status: LineStatus) => void): this;
    emit(event: 'status', status: LineStatus): boolean;
}
export declare class WebexCallingService extends EventEmitter {
    private accessToken;
    private callingClient;
    private line;
    private activeCall;
    constructor(accessToken: string);
    /** Initialise the SDK and register the first available line. */
    start(): Promise<void>;
    /** Dial a PSTN number. */
    makeCall(number: string): Promise<void>;
    /** Send DTMF digits into the active call. */
    sendDtmf(digits: string): void;
    /** End the active call. */
    hangUp(): void;
    private _attachLineEvents;
    private _attachCallEvents;
    /**
     * Deletes stale Mobius web device registrations for this user.
     * Prevents 403 "User device limit exceeded" on line.register().
     */
    private _cleanupMobiusDevices;
    private _emitStatus;
}
declare global {
    interface Window {
        webexBridge: import('../preload/preload').WebexBridge;
    }
}
//# sourceMappingURL=webex-calling.d.ts.map