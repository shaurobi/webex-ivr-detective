/**
 * audio-capture.ts
 *
 * Captures remote call audio using the Web Audio API and forwards
 * base64-encoded WAV chunks to the main process for Whisper transcription.
 *
 * Why Web Audio API instead of MediaRecorder?
 * MediaRecorder on a remote WebRTC stream in Electron does not fire
 * ondataavailable during the call — only at stop(). The ScriptProcessorNode
 * approach captures raw PCM samples continuously via onaudioprocess, which
 * fires reliably even on remote WebRTC streams.
 *
 * Architecture:
 *   MediaStream → AudioContext → MediaStreamSource → ScriptProcessor → PCM buffer
 *   Every CHUNK_INTERVAL_MS: accumulated PCM → WAV → base64 → main process → Whisper
 */
import type { WebexBridge } from '../preload/preload';
declare global {
    interface Window {
        webexBridge: WebexBridge;
    }
}
export declare function hookRTCPeerConnection(): void;
/**
 * Start recording the remote call audio stream using Web Audio API.
 * Waits for the track's "unmute" event before creating the AudioContext
 * so we don't capture silence while ICE is still negotiating.
 */
export declare function startCallRecording(stream: MediaStream): void;
export declare function stopRecording(): void;
//# sourceMappingURL=audio-capture.d.ts.map