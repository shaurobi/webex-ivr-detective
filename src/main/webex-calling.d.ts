/**
 * webex-calling.ts
 * Initialises the @webex/calling SDK, creates a CallingClient,
 * retrieves the first available line, registers it, and wires up
 * event listeners that emit typed events to the rest of the app.
 */
import { EventEmitter } from 'events';
export interface LineStatus {
    state: 'idle' | 'registering' | 'registered' | 'unregistered' | 'error';
    message?: string;
    info?: unknown;
}
export declare interface WebexCallingService {
    on(event: 'status', listener: (status: LineStatus) => void): this;
    emit(event: 'status', status: LineStatus): boolean;
}
export declare class WebexCallingService extends EventEmitter {
    private accessToken;
    private callingClient;
    private line;
    constructor(accessToken: string);
    /** Initialise Webex, create the CallingClient, and register the first line. */
    start(): Promise<void>;
    /** Deregister and clean up. */
    stop(): Promise<void>;
    private _attachLineEvents;
    private _emitStatus;
}
//# sourceMappingURL=webex-calling.d.ts.map