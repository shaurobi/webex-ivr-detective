/**
 * transcription.ts (headless)
 *
 * Buffers incoming WAV audio chunks from the browser page and sends them to
 * OpenAI Whisper for transcription. Flushes are debounced to avoid hammering
 * the API on every tiny chunk. This is a straight copy of the Electron
 * transcription module — it has no Electron dependency, and living under
 * src/headless keeps the container build self-contained.
 */

import { OpenAI } from 'openai';
import { toFile } from 'openai/uploads';

let openai: OpenAI | null = null;

function getClient(): OpenAI {
  if (!openai) {
    const apiKey = process.env.OPENAI_API_KEY;
    if (!apiKey) throw new Error('OPENAI_API_KEY is not set');
    openai = new OpenAI({ apiKey });
  }
  return openai;
}

const chunks: Buffer[] = [];
let flushTimer: ReturnType<typeof setTimeout> | null = null;
let pendingFlush: Promise<string | null> | null = null;

// Minimum audio size before we bother calling Whisper (~1s of 16kHz/16-bit WAV).
const MIN_BYTES = 10_000;
// How long after the last chunk arrives before we flush (ms).
const DEBOUNCE_MS = 500;

/** Called whenever the page sends an audio chunk. */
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
