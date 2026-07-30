# Headless / Docker deployment

This is the unattended, containerisable variant of the IVR Detective. It keeps
the Webex Calling SDK and the entire audio-capture + Whisper pipeline, but drops
Electron's window, tray, and IPC in favour of **headless Chromium driven by
Playwright**.

## Why headless still means "a browser"

`@webex/calling` is a browser WebRTC SDK — it needs `RTCPeerConnection`,
`navigator.mediaDevices.getUserMedia`, and the Web Audio API. None of those
exist in plain Node.js. So the headless build runs a real Chromium engine with
no visible window; it does **not** run the SDK in Node. Chromium's built-in fake
media device (`--use-fake-device-for-media-stream`) satisfies `getUserMedia`
(the mic track is muted — IVR testing is listen-only), and remote call audio is
captured through the same Web Audio graph the Electron build uses.

## Architecture

```
Claude (agent)
    ↕  stdio MCP
mcp-server.js                        (unchanged stdio → REST proxy)
    ↕  HTTP (127.0.0.1:3282)
dist/headless/host.js  ── Express (REST + serves renderer bundle)
                       ── CallManager (call state + transcript)
                       ── Whisper transcription
                       └─ Playwright ── headless Chromium
                                          └─ headless renderer bundle
                                               └─ Webex Calling SDK + audio capture
```

The Electron IPC/preload bridge is replaced by Playwright:

| Direction | Electron build | Headless build |
|---|---|---|
| host → page (commands) | `webContents.send('call-command')` | `page.evaluate(() => window.__ivrDispatchCommand(cmd))` |
| page → host (status/audio) | `ipcRenderer.send(...)` | `page.exposeFunction('__ivrReportStatus' / '__ivrReportAudio')` |
| token provider | `ipcMain.handle('webex:get-token')` | `page.exposeFunction('__ivrGetToken')` |

`src/renderer/headless-entry.ts` installs a `window.webexBridge` shim over those
Playwright functions and then boots the **unmodified** renderer, so
`webex-calling.ts` and `audio-capture.ts` are shared verbatim between both builds.

## Build & run locally

```bash
npm install
npm run build:headless        # tsc host + webpack renderer bundle
npx playwright install chromium   # only needed for local (non-Docker) runs

# .env must contain WEBEX_ACCESS_TOKEN and OPENAI_API_KEY (see .env.example)
npm run start:headless
```

The host logs `Webex line registered ✓` once the SDK is ready. It then serves the
same REST API the Electron build did on `127.0.0.1:3282`.

## Run in Docker

```bash
docker build -t ivr-detective .

docker run -d --name ivr \
  -e WEBEX_ACCESS_TOKEN=xxx \
  -e OPENAI_API_KEY=sk-xxx \
  ivr-detective
```

The container `CMD` starts the calling engine (`host.js`). Port 3282 is bound to
`127.0.0.1` inside the container and is intentionally **not** published — it
controls a live phone line and should not be exposed to the network.

### Connecting Claude to the container

`mcp-server.js` is a stdio proxy that talks to the REST API on 127.0.0.1:3282.
Run it inside the same container so it shares that loopback interface:

```json
{
  "mcpServers": {
    "webex-ivr": {
      "command": "docker",
      "args": ["exec", "-i", "ivr", "node", "/app/mcp-server.js"]
    }
  }
}
```

The container must already be running (and registered) before Claude connects.

## Notes & limitations

- **Token expiry.** Personal Webex tokens expire after 12 hours. For unattended
  or scheduled runs use a bot token with a Calling + PSTN licence.
- **One call at a time.** The `CallManager` is a singleton with a single active
  call, same as the Electron build. Run multiple containers for concurrency
  (each needs its own Webex line).
- **Audio-chunk transport.** Chunks (~128 KB of base64 WAV every 3 s) cross the
  page→host boundary via `exposeFunction` (CDP). This is fine at IVR volumes; if
  you scale up, switch the shim's `reportAudioChunk` to POST directly to an
  Express endpoint.
- **What is verified.** The build, the REST contract, static bundle serving, and
  the page/host bridge wiring are covered. A live call requires real Webex
  credentials + PSTN and was not exercised here.
```
