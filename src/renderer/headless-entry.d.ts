/**
 * headless-entry.ts — renderer entry for the headless (Playwright) build.
 *
 * The Electron build injects `window.webexBridge` via a preload script over
 * IPC. Headless Chromium has no preload/IPC, so this entry installs an
 * equivalent bridge backed by Playwright:
 *   - page → host  : functions the host registered with page.exposeFunction
 *                    (`__ivrGetToken`, `__ivrReportStatus`, `__ivrReportAudio`).
 *   - host → page  : the host calls `window.__ivrDispatchCommand(cmd)` via
 *                    page.evaluate; we store the renderer's command handler there.
 *
 * Once the shim is in place we boot the *unmodified* renderer (`./index`),
 * which then drives the Webex SDK and audio capture exactly as under Electron.
 */
import type { WebexBridge, CallCommand } from '../preload/preload';
declare global {
    interface Window {
        webexBridge: WebexBridge;
        __ivrGetToken: () => Promise<string | null>;
        __ivrReportStatus: (status: string) => Promise<void>;
        __ivrReportAudio: (base64: string) => Promise<void>;
        __ivrDispatchCommand?: (cmd: CallCommand) => void;
        __ivrOnTranscript?: (text: string) => void;
    }
}
//# sourceMappingURL=headless-entry.d.ts.map