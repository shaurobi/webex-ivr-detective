/**
 * ipc-handlers.ts
 *
 * Bridges the renderer (Webex SDK, audio capture) and the main process
 * (call manager, MCP server, transcription).
 */
import { BrowserWindow } from 'electron';
export declare function registerIpcHandlers(getWindow: () => BrowserWindow | null): void;
//# sourceMappingURL=ipc-handlers.d.ts.map