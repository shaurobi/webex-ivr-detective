/**
 * rest-server.ts (headless)
 *
 * Express REST API that the stdio MCP proxy (mcp-server.js) calls into, plus
 * static hosting of the headless renderer bundle. Same endpoints and shapes as
 * the Electron build's mcp-server.ts, minus any Electron dependency.
 *
 * Endpoints:
 *   GET  /status          → { status, transcript }
 *   GET  /transcript      → { transcript }
 *   GET  /ready           → { ready }         (line registered?)
 *   POST /make-call       ← { number }
 *   POST /send-dtmf       ← { digits }
 *   POST /hang-up
 *   POST /wait-for-speech ← { timeout_seconds? }  (long-poll)
 */
import http from 'http';
import type { CallManager } from './call-manager';
export interface RestServerHandle {
    server: http.Server;
    /** Set by the host once the Webex line has registered. */
    setReady: (ready: boolean) => void;
}
export declare function startRestServer(port: number, cm: CallManager, rendererDir: string): Promise<RestServerHandle>;
//# sourceMappingURL=rest-server.d.ts.map