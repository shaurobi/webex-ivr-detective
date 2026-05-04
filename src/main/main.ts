/**
 * main.ts — Electron main process.
 *
 * Creates the calling window (toggleable via tray icon), starts the MCP server,
 * and wires up IPC between the renderer and the call manager.
 */

import path from 'path';
import fs from 'fs';
import { app, BrowserWindow, Tray, Menu, nativeImage, session } from 'electron';
import dotenv from 'dotenv';

import { registerIpcHandlers } from './ipc-handlers';
import { startMcpServer } from './mcp-server';

dotenv.config({ path: path.resolve(__dirname, '../../.env') });

// ---------------------------------------------------------------------------
// Globals
// ---------------------------------------------------------------------------

let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;

// ---------------------------------------------------------------------------
// Window
// ---------------------------------------------------------------------------

function createWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 900,
    height: 650,
    title: 'Webex IVR Agent',
    show: true, // visible by default so you can watch what's happening
    webPreferences: {
      preload: path.join(__dirname, '../preload/preload.js'),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: false,
    },
  });

  // Load from HTTP so the Webex SDK's XHR calls resolve correctly.
  // file:// breaks relative URL resolution (hits local filesystem instead of Webex APIs).
  const port = parseInt(process.env.MCP_PORT ?? '3282', 10);
  win.loadURL(`http://localhost:${port}`);
  win.webContents.openDevTools({ mode: 'bottom' });

  // Mirror renderer console messages to a log file Claude can read directly.
  const logPath = path.resolve(__dirname, '../../renderer.log');
  fs.writeFileSync(logPath, `--- Renderer log started ${new Date().toISOString()} ---\n`);
  win.webContents.on('console-message', (_event, level, message, line, sourceId) => {
    const src = sourceId ? path.basename(sourceId) : '';
    const entry = `[${['verbose','info','warn','error'][level] ?? level}] ${src}:${line} ${message}\n`;
    fs.appendFileSync(logPath, entry);
  });

  return win;
}

// ---------------------------------------------------------------------------
// Tray icon — lets you show/hide the window without quitting
// ---------------------------------------------------------------------------

function createTray(win: BrowserWindow): Tray {
  // Use a blank 16×16 image if no icon file is present.
  const icon = nativeImage.createEmpty();
  const t = new Tray(icon);
  t.setToolTip('Webex IVR Agent');

  const updateMenu = () => {
    const visible = win.isVisible();
    t.setContextMenu(Menu.buildFromTemplate([
      {
        label: visible ? 'Hide window' : 'Show window',
        click: () => {
          if (win.isVisible()) win.hide();
          else win.show();
          updateMenu();
        },
      },
      { type: 'separator' },
      { label: 'Quit', click: () => app.quit() },
    ]));
  };

  updateMenu();
  win.on('show', updateMenu);
  win.on('hide', updateMenu);

  return t;
}

// ---------------------------------------------------------------------------
// App lifecycle
// ---------------------------------------------------------------------------

app.whenReady().then(async () => {
  // Allow microphone access — required for getUserMedia in the renderer
  // so the Webex SDK can build a valid SDP offer for the WebRTC call.
  // Grant microphone access automatically — required for getUserMedia so
  // the Webex SDK can build a valid SDP offer for the WebRTC call.
  session.defaultSession.setPermissionRequestHandler((_webContents, permission, callback) => {
    callback(permission === 'media');
  });

  session.defaultSession.setPermissionCheckHandler((_webContents, permission) => {
    return permission === 'media';
  });

  mainWindow = createWindow();
  tray = createTray(mainWindow);

  // IPC handlers bridge the renderer ↔ call manager ↔ MCP server.
  registerIpcHandlers(() => mainWindow);

  // Start the MCP HTTP server so Claude can connect.
  const port = parseInt(process.env.MCP_PORT ?? '3282', 10);
  await startMcpServer(port, () => mainWindow);
  console.log(`[Main] MCP server listening on http://localhost:${port}/sse`);

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      mainWindow = createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  // Don't quit when the window is closed — keep the tray + MCP server alive.
  // Quit only via the tray menu or when the app is explicitly terminated.
  if (process.platform !== 'darwin') {
    // On Windows/Linux closing the last window quits unless we prevent it.
    // We handle quit via the tray, so just hide instead.
  }
});
