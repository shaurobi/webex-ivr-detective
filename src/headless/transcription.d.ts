/**
 * transcription.ts (headless)
 *
 * Buffers incoming WAV audio chunks from the browser page and sends them to
 * OpenAI Whisper for transcription. Flushes are debounced to avoid hammering
 * the API on every tiny chunk. This is a straight copy of the Electron
 * transcription module — it has no Electron dependency, and living under
 * src/headless keeps the container build self-contained.
 */
/** Called whenever the page sends an audio chunk. */
export declare function addAudioChunk(base64: string): void;
/**
 * Attempts to transcribe the buffered audio.
 * Returns the transcript text, or null if there's not enough audio yet.
 * Debounced — if called rapidly, waits for DEBOUNCE_MS of silence first.
 */
export declare function flushTranscript(): Promise<string | null>;
//# sourceMappingURL=transcription.d.ts.map