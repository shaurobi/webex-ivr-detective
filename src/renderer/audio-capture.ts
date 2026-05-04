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

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const TARGET_SAMPLE_RATE = 16_000; // Whisper works best at 16 kHz
const CHUNK_INTERVAL_MS = 3_000;   // Send a chunk every 3 seconds
const PROCESSOR_BUFFER = 4_096;    // ScriptProcessor buffer size (samples)
const MIN_CHUNK_SECONDS = 1;       // skip chunks shorter than 1 second

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------

let audioContext: AudioContext | null = null;
let audioElement: HTMLAudioElement | null = null;
let audioSource: MediaElementAudioSourceNode | null = null;
let scriptProcessor: ScriptProcessorNode | null = null;
let sampleBuffer: Float32Array[] = [];
let chunkTimer: ReturnType<typeof setInterval> | null = null;
let chunkCount = 0;

// ---------------------------------------------------------------------------
// RTCPeerConnection hook — ICE state logging ONLY
// ---------------------------------------------------------------------------

// Stores the stream from the SDK's own RTCPeerConnection (with streams.length > 0)
// so startCallRecording can prefer it over a manually constructed MediaStream.
let sdkStream: MediaStream | null = null;

// Stores the SDK's own <audio> element (the one actually playing remote audio).
// Intercepted via srcObject patch so we can use createMediaElementSource on it.
let sdkAudioElement: HTMLAudioElement | null = null;

/**
 * Patch HTMLMediaElement.prototype.srcObject to intercept the Webex SDK's
 * internal <audio> element. The SDK creates an audio element and sets its
 * srcObject to the remote MediaStream — that's the element that's audibly
 * playing, so we need createMediaElementSource on THAT element.
 */
function patchSrcObject(): void {
  const proto = HTMLMediaElement.prototype;
  const descriptor = Object.getOwnPropertyDescriptor(proto, 'srcObject');
  if (!descriptor?.set) {
    console.warn('[AudioCapture] srcObject descriptor not found — cannot patch');
    return;
  }
  const originalSet = descriptor.set;

  Object.defineProperty(proto, 'srcObject', {
    ...descriptor,
    set(value: unknown) {
      if (value instanceof MediaStream) {
        const audioTracks = value.getAudioTracks();
        if (audioTracks.length > 0 && this instanceof HTMLAudioElement) {
          const el = this as HTMLAudioElement;
          console.log(`[AudioCapture] SDK set srcObject on <audio> with ${audioTracks.length} audio track(s)`);
          sdkAudioElement = el;

          // If we're already capturing with a fallback element, restart immediately
          // using the SDK's element (which is the one actually playing audio).
          if (audioContext) {
            console.log('[AudioCapture] Already capturing — switching to SDK audio element');
            // Small delay to let the SDK finish setting up (play() etc.)
            setTimeout(() => {
              if (sdkAudioElement) {
                restartWithSdkElement();
              }
            }, 200);
          }
        }
      }
      originalSet.call(this, value);
    },
  });
  console.log('[AudioCapture] srcObject patch installed ✓');
}

export function hookRTCPeerConnection(): void {
  patchSrcObject();
  const OriginalPC = window.RTCPeerConnection;

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (window as any).RTCPeerConnection = class PatchedPC extends OriginalPC {
    constructor(config?: RTCConfiguration) {
      super(config);

      this.addEventListener('track', (event: RTCTrackEvent) => {
        if (event.track.kind === 'audio' && event.streams.length > 0) {
          sdkStream = event.streams[0];
        }
      });
    }
  };

}

// ---------------------------------------------------------------------------
// Public API — called from webex-calling.ts remote_media handler
// ---------------------------------------------------------------------------

/**
 * Start recording the remote call audio stream using Web Audio API.
 * Waits for the track's "unmute" event before creating the AudioContext
 * so we don't capture silence while ICE is still negotiating.
 */
export function startCallRecording(stream: MediaStream): void {
  const preferredStream = sdkStream ?? stream;
  sdkStream = null; // consume it

  const tracks = preferredStream.getAudioTracks();
  if (tracks.length === 0) {
    console.warn('[AudioCapture] No audio tracks — cannot record');
    return;
  }

  const track = tracks[0];

  // Stop any existing recorder before setting up a new one.
  stopRecording();

  if (!track.muted) {
    startWebAudioCapture(preferredStream);
  } else {
    const onUnmute = () => startWebAudioCapture(preferredStream);
    track.addEventListener('unmute', onUnmute, { once: true });

    // Safety fallback: if unmute never fires within 10s, start anyway.
    setTimeout(() => {
      if (!audioContext) {
        track.removeEventListener('unmute', onUnmute);
        startWebAudioCapture(preferredStream);
      }
    }, 10_000);
  }
}

// ---------------------------------------------------------------------------
// Internal — Web Audio API capture
// ---------------------------------------------------------------------------

/**
 * Hot-swap the audio source to the SDK's element mid-capture.
 * Disconnects the old source and reconnects using the SDK's audio element.
 */
function restartWithSdkElement(): void {
  const el = sdkAudioElement;
  if (!el || !audioContext || !scriptProcessor) return;
  sdkAudioElement = null;

  console.log('[AudioCapture] Switching source to SDK audio element');

  // Disconnect old source
  if (audioSource) {
    audioSource.disconnect();
    audioSource = null;
  }
  // Disconnect and clean up old fallback element (not the SDK's)
  if (audioElement && audioElement !== el) {
    audioElement.pause();
    audioElement.srcObject = null;
    audioElement.remove();
  }
  audioElement = el;

  try {
    // The SDK element likely already has a MediaElementSource (throws DOMException
    // if we try createMediaElementSource again). Instead, extract the stream from
    // its srcObject and use createMediaStreamSource — an independent tap.
    const sdkStream = el.srcObject instanceof MediaStream ? el.srcObject : null;
    if (!sdkStream) {
      console.error('[AudioCapture] SDK element srcObject is not a MediaStream');
      return;
    }

    // createMediaStreamSource taps the stream the SDK is actively rendering.
    const streamSource = audioContext.createMediaStreamSource(sdkStream);
    audioSource = streamSource as unknown as MediaElementAudioSourceNode;

    const silencer = audioContext.createGain();
    silencer.gain.value = 0;
    streamSource.connect(scriptProcessor);
    scriptProcessor.connect(silencer);
    silencer.connect(audioContext.destination);
    console.log('[AudioCapture] Switched to SDK stream ✓');
  } catch (err) {
    const msg = err instanceof DOMException ? `${err.name}: ${err.message}` : String(err);
    console.error('[AudioCapture] restartWithSdkElement error:', msg);
  }
}

async function startWebAudioCapture(stream: MediaStream): Promise<void> {
  if (audioContext) {
    stopRecording();
  }

  const tracks = stream.getAudioTracks();
  if (tracks.length === 0) {
    console.warn('[AudioCapture] Stream has no audio tracks — cannot capture');
    return;
  }

  try {
    // Use default sample rate (48kHz on most systems).
    // Forcing 16kHz breaks MediaStreamSource with WebRTC remote tracks in Electron —
    // Chrome's WebRTC pipeline runs at 48kHz internally and the bridge silently produces zeros.
    // We downsample to 16kHz ourselves before encoding for Whisper.
    audioContext = new AudioContext();

    // Chrome suspends AudioContext on pages without a prior user gesture.
    // A suspended context fires onaudioprocess with all-zero samples.
    if (audioContext.state === 'suspended') {
      await audioContext.resume();
    }

    // Prefer the SDK's own <audio> element (intercepted via srcObject patch).
    // That element IS audibly playing the remote audio, so createMediaElementSource
    // on it gives us the actual decoded PCM. Creating our own element with the same
    // stream returns silence because Chrome only decodes audio once per stream.
    if (sdkAudioElement) {
      audioElement = sdkAudioElement;
      sdkAudioElement = null;
    } else {
      audioElement = document.createElement('audio');
      audioElement.srcObject = stream;
      audioElement.muted = false;
      audioElement.volume = 1;
      audioElement.autoplay = true;
      document.body.appendChild(audioElement);
      await audioElement.play().catch(e => console.warn('[AudioCapture] audio.play() failed:', e));
    }

    audioSource = audioContext.createMediaElementSource(audioElement);

    // ScriptProcessorNode is deprecated but universally supported and reliably
    // fires onaudioprocess on remote WebRTC streams in Electron.
    // AudioWorklet is the modern alternative but requires more setup.
    scriptProcessor = audioContext.createScriptProcessor(PROCESSOR_BUFFER, 1, 1);

    sampleBuffer = [];
    chunkCount = 0;

    scriptProcessor.onaudioprocess = (event: AudioProcessingEvent) => {
      // getChannelData returns a Float32Array view — copy it since the buffer is reused.
      sampleBuffer.push(new Float32Array(event.inputBuffer.getChannelData(0)));
    };

    // Silence the final output so IVR doesn't play through speakers,
    // while still letting audio flow through the full graph for capture.
    const silencer = audioContext.createGain();
    silencer.gain.value = 0;

    // Connect: source → processor → silencer → destination
    audioSource.connect(scriptProcessor);
    scriptProcessor.connect(silencer);
    silencer.connect(audioContext.destination);

    console.log('[AudioCapture] Web Audio capture started ✓ — ScriptProcessor connected');

    // Send accumulated PCM as a WAV chunk every CHUNK_INTERVAL_MS
    chunkTimer = setInterval(() => {
      flushChunk();
    }, CHUNK_INTERVAL_MS);

  } catch (err) {
    console.error('[AudioCapture] Failed to start Web Audio capture:', err);
    audioContext = null;
    scriptProcessor = null;
    audioSource = null;
  }
}

/**
 * Merge accumulated sample buffers into a single Float32Array,
 * downsample to TARGET_SAMPLE_RATE, encode as WAV, and send to main process.
 */
function flushChunk(): void {
  if (sampleBuffer.length === 0) {
    console.log('[AudioCapture] flushChunk — no samples yet, skipping');
    return;
  }

  // Merge all accumulated Float32Arrays
  const totalSamples = sampleBuffer.reduce((acc, buf) => acc + buf.length, 0);
  const nativeSampleRate = audioContext?.sampleRate ?? 48_000;
  const durationSeconds = totalSamples / nativeSampleRate;

  if (durationSeconds < MIN_CHUNK_SECONDS) {
    console.log(`[AudioCapture] flushChunk — only ${durationSeconds.toFixed(2)}s (< ${MIN_CHUNK_SECONDS}s min), skipping`);
    return;
  }

  const merged = new Float32Array(totalSamples);
  let offset = 0;
  for (const buf of sampleBuffer) {
    merged.set(buf, offset);
    offset += buf.length;
  }
  sampleBuffer = []; // clear for next chunk

  // Downsample from native rate to TARGET_SAMPLE_RATE for Whisper
  const resampled = downsample(merged, nativeSampleRate, TARGET_SAMPLE_RATE);

  const wavBytes = encodeWAV(resampled, TARGET_SAMPLE_RATE);
  const base64 = uint8ToBase64(wavBytes);

  chunkCount++;
  console.log(`[AudioCapture] Chunk #${chunkCount} — ${durationSeconds.toFixed(2)}s, ${resampled.length} samples @ ${TARGET_SAMPLE_RATE}Hz, WAV=${wavBytes.length} bytes`);

  try {
    window.webexBridge.reportAudioChunk(base64);
  } catch (err) {
    console.error('[AudioCapture] Failed to send chunk:', err);
  }
}

export function stopRecording(): void {
  if (chunkTimer) {
    clearInterval(chunkTimer);
    chunkTimer = null;
  }

  // Flush any remaining samples before stopping
  if (sampleBuffer.length > 0) {
    console.log('[AudioCapture] Flushing final chunk before stop…');
    flushChunk();
  }

  if (scriptProcessor) {
    scriptProcessor.disconnect();
    scriptProcessor.onaudioprocess = null;
    scriptProcessor = null;
  }

  if (audioSource) {
    audioSource.disconnect();
    audioSource = null;
  }

  if (audioElement) {
    audioElement.pause();
    audioElement.srcObject = null;
    audioElement.remove();
    audioElement = null;
  }

  if (audioContext) {
    audioContext.close().catch(() => { /* ignore */ });
    audioContext = null;
  }

  sampleBuffer = [];
  console.log('[AudioCapture] Web Audio capture stopped');
}

// ---------------------------------------------------------------------------
// Resampling
// ---------------------------------------------------------------------------

/**
 * Simple linear interpolation downsampler.
 * Good enough for speech — Whisper is robust to minor interpolation artifacts.
 */
function downsample(samples: Float32Array, fromRate: number, toRate: number): Float32Array {
  if (fromRate === toRate) return samples;
  const ratio = fromRate / toRate;
  const outputLength = Math.floor(samples.length / ratio);
  const output = new Float32Array(outputLength);
  for (let i = 0; i < outputLength; i++) {
    const pos = i * ratio;
    const idx = Math.floor(pos);
    const frac = pos - idx;
    const a = samples[idx] ?? 0;
    const b = samples[idx + 1] ?? 0;
    output[i] = a + frac * (b - a);
  }
  return output;
}

// ---------------------------------------------------------------------------
// WAV encoding helpers
// ---------------------------------------------------------------------------

function floatTo16BitPCM(float32Array: Float32Array): Int16Array {
  const int16 = new Int16Array(float32Array.length);
  for (let i = 0; i < float32Array.length; i++) {
    const s = Math.max(-1, Math.min(1, float32Array[i]));
    int16[i] = s < 0 ? s * 0x8000 : s * 0x7FFF;
  }
  return int16;
}

function encodeWAV(samples: Float32Array, sampleRate: number): Uint8Array {
  const pcm = floatTo16BitPCM(samples);
  const dataLength = pcm.byteLength;
  const buffer = new ArrayBuffer(44 + dataLength);
  const view = new DataView(buffer);

  // RIFF header
  writeStr(view, 0, 'RIFF');
  view.setUint32(4, 36 + dataLength, true);
  writeStr(view, 8, 'WAVE');

  // fmt  chunk
  writeStr(view, 12, 'fmt ');
  view.setUint32(16, 16, true);           // chunk size
  view.setUint16(20, 1, true);            // PCM format
  view.setUint16(22, 1, true);            // mono
  view.setUint32(24, sampleRate, true);   // sample rate
  view.setUint32(28, sampleRate * 2, true); // byte rate (sampleRate * channels * bitsPerSample/8)
  view.setUint16(32, 2, true);            // block align
  view.setUint16(34, 16, true);           // bits per sample

  // data chunk
  writeStr(view, 36, 'data');
  view.setUint32(40, dataLength, true);

  const uint8 = new Uint8Array(buffer);
  uint8.set(new Uint8Array(pcm.buffer), 44);

  return uint8;
}

function writeStr(view: DataView, offset: number, str: string): void {
  for (let i = 0; i < str.length; i++) {
    view.setUint8(offset + i, str.charCodeAt(i));
  }
}

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}
