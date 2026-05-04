/**
 * transcription.ts
 *
 * Buffers incoming WebM/Opus audio chunks from the renderer and sends them
 * to OpenAI Whisper for transcription.  Flushes are debounced to avoid
 * hammering the API on every tiny chunk.
 */

import { OpenAI } from 'openai';
import { toFile } from 'openai/uploads';

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------

let openai: OpenAI | null = null;

function getClient(): OpenAI {
  if (!openai) {
    const apiKey = process.env.OPENAI_API_KEY;
    if (!apiKey) throw new Error('OPENAI_API_KEY is not set in .env');
    openai = new OpenAI({ apiKey });
  }
  return openai;
}

const chunks: Buffer[] = [];
let flushTimer: ReturnType<typeof setTimeout> | null = null;
let pendingFlush: Promise<string | null> | null = null;

// Minimum audio size before we bother calling Whisper (~1s of 16kHz/16-bit WAV = 32000 bytes)
const MIN_BYTES = 10_000;
// How long after the last chunk arrives before we flush (ms)
// Chunks arrive every 3s, so 500ms debounce means each chunk is transcribed promptly.
const DEBOUNCE_MS = 500;

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/** Called by ipc-handlers whenever the renderer sends an audio chunk. */
export function addAudioChunk(base64: string): void {
  chunks.push(Buffer.from(base64, 'base64'));
}

/**
 * Attempts to transcribe the buffered audio.
 * Returns the transcript text, or null if there's not enough audio yet.
 * Debounced — if called rapidly, waits for DEBOUNCE_MS of silence first.
 */
export function flushTranscript(): Promise<string | null> {
  if (flushTimer) clearTimeout(flushTimer);

  if (!pendingFlush) {
    pendingFlush = new Promise<string | null>((resolve) => {
      flushTimer = setTimeout(async () => {
        pendingFlush = null;
        flushTimer = null;

        if (chunks.length === 0) {
          resolve(null);
          return;
        }

        const combined = Buffer.concat(chunks.splice(0)); // drain buffer
        if (combined.length < MIN_BYTES) {
          resolve(null);
          return;
        }

        try {
          const text = await transcribeBuffer(combined);
          resolve(text);
        } catch (err) {
          console.error('[Transcription] Whisper error:', err);
          resolve(null);
        }
      }, DEBOUNCE_MS);
    });
  }

  return pendingFlush;
}

// ---------------------------------------------------------------------------
// Whisper call
// ---------------------------------------------------------------------------

async function transcribeBuffer(audio: Buffer): Promise<string | null> {
  const client = getClient();

  const file = await toFile(audio, 'audio.wav', { type: 'audio/wav' });

  const response = await client.audio.transcriptions.create({
    file,
    model: 'whisper-1',
    language: 'en',
  });

  const text = response.text?.trim();
  if (!text) return null;

  console.log(`[Transcription] "${text}"`);
  return text;
}
