/**
 * webex-calling.ts  (preload bundle)
 *
 * Compiled as CommonJS by tsconfig.preload.json, so Node.js require() works.
 * Runs inside the renderer process, so browser globals like `window` exist too.
 * That dual access is exactly what the Webex SDK needs.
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
    start(): Promise<void>;
    stop(): Promise<void>;
    private _attachLineEvents;
    private _emitStatus;
}
//# sourceMappingURL=webex-calling.d.ts.map