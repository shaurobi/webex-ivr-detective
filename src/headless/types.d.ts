/**
 * types.ts — shared types for the headless host.
 *
 * Kept independent of the Electron build so the headless bundle compiles
 * without pulling in `electron` (which cannot be installed in a slim
 * container image).
 */
export type CallStatus = 'idle' | 'ringing' | 'connected' | 'ended' | 'error';
export interface TranscriptEntry {
    timestamp: number;
    text: string;
}
/** A command the host sends into the browser page to drive the Webex SDK. */
export interface CallCommand {
    type: 'make_call' | 'send_dtmf' | 'hang_up';
    number?: string;
    digits?: string;
}
//# sourceMappingURL=types.d.ts.map