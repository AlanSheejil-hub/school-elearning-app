const SPEECH_LEVEL = 0.012;
const PREROLL_MS = 384;

function rms(samples: Float32Array) {
  let power = 0;
  for (const sample of samples) power += sample * sample;
  return Math.sqrt(power / samples.length);
}

function waveClip(frames: Float32Array[], sampleRate: number) {
  const audioBytes = frames.reduce((size, frame) => size + frame.length * 2, 0);
  const header = new DataView(new ArrayBuffer(44));
  header.setUint32(0, 0x52494646); // RIFF
  header.setUint32(4, 36 + audioBytes, true);
  header.setUint32(8, 0x57415645); // WAVE
  header.setUint32(12, 0x666d7420); // fmt
  header.setUint32(16, 16, true);
  header.setUint16(20, 1, true); // PCM
  header.setUint16(22, 1, true); // Mono
  header.setUint32(24, sampleRate, true);
  header.setUint32(28, sampleRate * 2, true);
  header.setUint16(32, 2, true);
  header.setUint16(34, 16, true);
  header.setUint32(36, 0x64617461); // data
  header.setUint32(40, audioBytes, true);

  const pcm = new DataView(new ArrayBuffer(audioBytes));
  let offset = 0;
  for (const frame of frames) {
    for (const sample of frame) {
      pcm.setInt16(offset, Math.max(-32768, Math.min(32767, sample * 32768)), true);
      offset += 2;
    }
  }
  return new Blob([header, pcm], { type: "audio/wav" });
}

type CaptureWindow = { waitMs: number; speechMs: number; silenceMs: number; waitFrom?: () => number | null };

export async function createCoachCapture(context: AudioContext, stream: MediaStream) {
  await context.audioWorklet.addModule("/coach-capture-processor.js");
  const source = context.createMediaStreamSource(stream);
  const microphone = new AudioWorkletNode(context, "coach-capture", { channelCount: 1, channelCountMode: "explicit" });
  source.connect(microphone);
  // The worklet sends frames to the browser without playing the microphone through the speakers.
  microphone.connect(context.destination);

  return function captureSpeech(
    signal: AbortSignal,
    { waitMs, speechMs, silenceMs, waitFrom }: CaptureWindow,
    onLevel: (level: number) => void,
  ): Promise<Blob | null> {
    return new Promise((resolve, reject) => {
      signal.throwIfAborted();
      const frames: Float32Array[] = [];
      const waitingSince = performance.now();
      let speechDuration = 0;
      let trailingSilence = 0;

      function cleanup() {
        window.clearInterval(interval);
        microphone.port.onmessage = null;
        microphone.onprocessorerror = null;
        signal.removeEventListener("abort", cancel);
        onLevel(0);
      }

      function cancel() {
        cleanup();
        reject(signal.reason);
      }

      const interval = window.setInterval(() => {
        if (!stream.active) {
          cleanup();
          reject(new Error("The microphone disconnected. Enable voice again to reconnect."));
          return;
        }
        const from = waitFrom ? waitFrom() : waitingSince;
        if (!speechDuration && from !== null && performance.now() - from >= waitMs) {
          cleanup();
          resolve(null);
        }
      }, 100);

      signal.addEventListener("abort", cancel, { once: true });
      microphone.onprocessorerror = () => {
        cleanup();
        reject(new Error("The microphone stopped recording. Enable voice to try again."));
      };
      microphone.port.onmessage = ({ data: frame }: MessageEvent<Float32Array>) => {
        const frameMs = frame.length / context.sampleRate * 1000;
        const level = rms(frame);
        onLevel(level);
        frames.push(frame);
        if (!speechDuration && level <= SPEECH_LEVEL) {
          if (frames.length * frameMs > PREROLL_MS) frames.shift();
          return;
        }

        speechDuration += frameMs;
        trailingSilence = level > SPEECH_LEVEL ? 0 : trailingSilence + frameMs;
        if (trailingSilence >= silenceMs || speechDuration >= speechMs) {
          cleanup();
          resolve(waveClip(frames, context.sampleRate));
        }
      };
    });
  };
}

export async function playCoachAudio(
  context: AudioContext, bytes: ArrayBuffer, signal: AbortSignal,
  onStart: () => void, onLevel: (level: number) => void,
) {
  const buffer = await context.decodeAudioData(bytes);
  signal.throwIfAborted();
  const source = context.createBufferSource();
  const analyser = context.createAnalyser();
  analyser.fftSize = 1024;
  const samples = new Float32Array(analyser.fftSize);
  source.buffer = buffer;
  source.connect(analyser);
  analyser.connect(context.destination);

  await new Promise<void>((resolve, reject) => {
    let meter: number | undefined;
    function cleanup() {
      window.clearInterval(meter);
      signal.removeEventListener("abort", cancel);
      source.onended = null;
      source.disconnect();
      analyser.disconnect();
      onLevel(0);
    }
    function cancel() {
      source.stop();
      cleanup();
      reject(signal.reason);
    }
    signal.addEventListener("abort", cancel, { once: true });
    source.onended = () => { cleanup(); resolve(); };
    try {
      source.start();
      onStart();
      meter = window.setInterval(() => {
        analyser.getFloatTimeDomainData(samples);
        onLevel(rms(samples));
      }, 32);
    } catch (error) {
      cleanup();
      reject(error);
    }
  });
}

export function speakCoachAnswer(answer: string, signal: AbortSignal, onStart: () => void): Promise<boolean> {
  const synthesis = window.speechSynthesis;
  const voice = synthesis?.getVoices().find((item) => item.localService && /^en(?:[-_]|$)/i.test(item.lang));
  if (!voice || signal.aborted) return Promise.resolve(false);

  return new Promise((resolve) => {
    const utterance = new SpeechSynthesisUtterance(answer);
    utterance.voice = voice;
    utterance.lang = voice.lang;
    utterance.rate = 0.9;
    let timeout: number;
    function finish(spoken: boolean) {
      window.clearTimeout(timeout);
      signal.removeEventListener("abort", cancel);
      utterance.onstart = null;
      utterance.onend = null;
      utterance.onerror = null;
      resolve(spoken);
    }
    utterance.onstart = onStart;
    function cancel() {
      finish(false);
      synthesis.cancel();
    }
    utterance.onend = () => finish(true);
    utterance.onerror = () => finish(false);
    signal.addEventListener("abort", cancel, { once: true });
    timeout = window.setTimeout(cancel, 90000);
    synthesis.speak(utterance);
  });
}

export async function narrateCoachText(
  context: AudioContext, book: { classroom_id: string; book_id: string }, text: string,
  signal: AbortSignal, onStart: () => void, onLevel: (level: number) => void,
) {
  try {
    const audio = await fetch("/api/student-coach-speech", {
      method: "POST", signal, headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ classroom_id: book.classroom_id, book_id: book.book_id, text }),
    });
    if (!audio.ok) throw new Error("Coach audio is unavailable.");
    await playCoachAudio(context, await audio.arrayBuffer(), signal, onStart, onLevel);
    return true;
  } catch {
    signal.throwIfAborted();
    try {
      return await speakCoachAnswer(text, signal, () => { onStart(); onLevel(0.055); });
    } finally {
      onLevel(0);
    }
  }
}
