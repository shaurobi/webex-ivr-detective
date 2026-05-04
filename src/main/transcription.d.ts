/**
 * transcription.ts
 *
 * Buffers incoming WebM/Opus audio chunks from the renderer and sends them
 * to OpenAI Whisper for transcription.  Flushes are debounced to avoid
 * hammering the API on every tiny chunk.
 */
/** Called by ipc-handlers whenever the renderer sends an audio chunk. */
export declare function addAudioChunk(base64: string): void;
/**
 * Attempts to transcribe the buffered audio.
 * Returns the transcript text, or null if there's not enough audio yet.
 * Debounced — if called rapidly, waits for DEBOUNCE_MS of silence first.
 */
export declare function flushTranscript(): Promise<string | null>;
//# sourceMappingURL=transcription.d.ts.map