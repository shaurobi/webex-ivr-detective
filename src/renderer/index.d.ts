/**
 * index.ts — Renderer entry point.
 *
 * 1. Hooks RTCPeerConnection BEFORE anything else (before the Webex SDK loads).
 * 2. Initialises the Webex SDK and registers the line.
 * 3. Listens for call commands from the main process (via IPC / contextBridge).
 * 4. Displays live status + transcript in the UI so you can watch what's happening.
 */
import type { WebexBridge } from '../preload/preload';
import './styles.css';
declare global {
    interface Window {
        webexBridge: WebexBridge;
    }
}
//# sourceMappingURL=index.d.ts.map