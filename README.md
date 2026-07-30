# Webex IVR Detective

An Electron application that lets Claude autonomously explore and audit Interactive Voice Response (IVR) phone systems. It makes real PSTN calls via the Webex Calling SDK, transcribes the audio in real time using OpenAI Whisper, and exposes a set of MCP tools so Claude can navigate menus, record what it hears, and produce a structured map of the entire IVR tree.

> **Running unattended / in Docker?** See [HEADLESS.md](HEADLESS.md) for the
> headless variant, which swaps Electron for Playwright-driven headless Chromium
> while keeping the Webex SDK and audio pipeline unchanged.

## How it works

```
Claude (agent)
    ↕  stdio MCP
mcp-server.js
    ↕  HTTP (localhost:3282)
Express server  ←→  CallManager  ←→  Electron renderer
                                          ↕
                                    Webex Calling SDK
                                    Web Audio API → Whisper
```

1. Claude calls `make_call(number)` — Electron dials out via Webex Calling.
2. Claude calls `wait_for_speech()` — remote audio is captured, chunked, and sent to OpenAI Whisper; the transcript is returned to Claude.
3. Claude calls `send_dtmf(digits)` — touch tones are sent to navigate menus.
4. Claude repeats steps 2–3 to breadth-first map the entire IVR tree.
5. Claude calls `hang_up()` and produces a structured report.

## Prerequisites

| Requirement | Notes |
|---|---|
| Node.js 18+ | Comes with npm |
| Webex account with Calling + PSTN licence | Personal access tokens expire in 12 hours; use a bot token for longer sessions |
| OpenAI API key | Used for Whisper speech-to-text |

## Setup

```bash
# 1. Install dependencies
npm install

# 2. Create your environment file
cp .env.example .env

# 3. Fill in .env with your credentials (see below)
```

**.env values:**

| Variable | Description |
|---|---|
| `WEBEX_ACCESS_TOKEN` | Personal access token from [developer.webex.com](https://developer.webex.com) |
| `OPENAI_API_KEY` | OpenAI API key (`sk-...`) |
| `MCP_PORT` | Port for the local MCP/Express server (default: `3282`) |

> **Token expiry:** Personal access tokens from developer.webex.com expire after **12 hours**. For anything longer than a quick test session — scheduled audits, overnight runs, CI pipelines — create a Webex bot account and use its bot token instead. Bot tokens do not expire. Swap it into `WEBEX_ACCESS_TOKEN` and make sure the bot account has a Webex Calling + PSTN licence assigned.

## Running

```bash
# Build and launch (production)
npm start

# Development mode — file watchers + auto-reload
npm run dev
```

The Electron window opens with a status badge, live transcript panel, and event log. The Express server starts on `http://localhost:3282` and the stdio MCP server is ready to accept connections from Claude.

## Connecting to Claude

Add this to your Claude Desktop MCP config (`claude_desktop_config.json`):

```json
{
  "mcpServers": {
    "webex-ivr": {
      "command": "node",
      "args": ["/absolute/path/to/mcp-server.js"]
    }
  }
}
```

The app **must already be running** before Claude connects. The MCP server is a thin stdio proxy to the Electron app — it does not start Electron itself.

### Available MCP tools

| Tool | Description |
|---|---|
| `make_call(number)` | Dial a PSTN number and wait for the call to connect |
| `wait_for_speech(timeout_seconds)` | Block until IVR audio is transcribed; returns the transcript text |
| `send_dtmf(digits)` | Send touch-tone digits (e.g. `"1"`, `"123"`, `"*"`) |
| `get_transcript()` | Return the full transcript accumulated so far |
| `get_call_status()` | Return the current call state (`idle`, `ringing`, `connected`, etc.) |
| `hang_up()` | End the active call |

## System prompt

`SYSTEM_PROMPT.md` contains a ready-made system prompt for Claude that instructs it to explore IVRs breadth-first, handle timeouts and dead-ends, and output a structured Markdown report. Paste it into Claude's system prompt field or a Claude Desktop profile.

## Project structure

```
src/
├── main/
│   ├── main.ts              # Electron app entry — window, tray, IPC setup
│   ├── webex-calling.ts     # Webex SDK init and line registration
│   ├── call-manager.ts      # Call state machine and transcript store
│   ├── mcp-server.ts        # Express REST endpoints (called by mcp-server.js)
│   ├── ipc-handlers.ts      # IPC bridge between main and renderer
│   └── transcription.ts     # Audio buffering and Whisper API calls
├── preload/
│   └── preload.ts           # contextBridge — exposes window.webexBridge to renderer
└── renderer/
    ├── index.ts             # Renderer entry, Webex service lifecycle, UI updates
    ├── webex-calling.ts     # Webex SDK client (browser context) — call + DTMF
    ├── audio-capture.ts     # Web Audio API capture → WAV chunks → IPC
    ├── index.html           # Minimal UI: status badge, transcript, log
    └── styles.css           # Dark theme
mcp-server.js                # Stdio MCP server — proxies Claude ↔ Express
SYSTEM_PROMPT.md             # Claude system prompt for IVR exploration
.env.example                 # Environment variable template
```

## Architecture notes

**Why Electron?** The Webex Calling SDK is designed for browser environments (WebRTC, Web Audio API). Electron provides a Chromium runtime so the SDK works without modification, while the main process handles file I/O, Express, and Node.js APIs.

**Why `http://localhost` instead of `file://`?** The Webex SDK makes XHR calls using relative URLs. Loading from `file://` breaks those requests due to browser security policy. Express serves the renderer bundle on the same origin so relative URLs resolve correctly.

**Audio capture approach:** `MediaRecorder` doesn't fire `ondataavailable` reliably on remote WebRTC streams in Electron. Instead, the renderer hooks `RTCPeerConnection` to intercept the remote audio stream and uses a `ScriptProcessorNode` to capture raw PCM, then downsamples from 48 kHz to 16 kHz before encoding as WAV for Whisper.

## Build commands

```bash
npm run build:main      # Compile src/main → dist/main (tsc)
npm run build:preload   # Compile src/preload → dist/preload (tsc)
npm run build:renderer  # Bundle src/renderer → dist/renderer (webpack)
npm run build           # All three
```

## License

MIT — see [LICENSE](LICENSE).
