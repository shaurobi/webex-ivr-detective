/**
 * mcp-server.ts
 *
 * Simple REST API that the standalone mcp-server.js (stdio) calls into.
 * Claude desktop launches mcp-server.js which proxies here.
 *
 * Endpoints:
 *   GET  /status          → { status, transcript }
 *   GET  /transcript      → { transcript }
 *   POST /make-call       ← { number }
 *   POST /send-dtmf       ← { digits }
 *   POST /hang-up
 *   POST /wait-for-speech ← { timeout_seconds? }  (long-poll)
 */
import { BrowserWindow } from 'electron';
export declare function startMcpServer(port: number, getWindow: () => BrowserWindow | null): Promise<void>;
//# sourceMappingURL=mcp-server.d.ts.map