/**
 * host.ts — headless host process (no Electron).
 *
 * Replaces the Electron main process. Responsibilities:
 *   1. Serve the renderer bundle + REST API (Express) — same contract the
 *      stdio MCP proxy (mcp-server.js) already speaks.
 *   2. Launch headless Chromium (Playwright) and load that renderer, which
 *      runs the browser-only Webex Calling SDK and captures call audio.
 *   3. Bridge page ↔ host using Playwright's exposeFunction / page.evaluate,
 *      standing in for the Electron IPC + preload bridge.
 *
 * The Webex SDK is a browser WebRTC SDK, so "headless" here means a real
 * Chromium engine with no visible window — not pure Node. Chromium's fake
 * media device satisfies getUserMedia; remote call audio is still captured
 * via the Web Audio graph exactly as in the Electron build.
 */
import type { CallCommand } from './types';
declare global {
    interface Window {
        __ivrDispatchCommand?: (cmd: CallCommand) => void;
    }
}
//# sourceMappingURL=host.d.ts.map