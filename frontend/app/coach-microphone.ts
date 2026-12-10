const MIME_TYPES = ["audio/webm;codecs=opus", "audio/mp4", "audio/ogg;codecs=opus"];
const SPEECH_LEVEL = 0.012;

function audioLevel(analyser: AnalyserNode, samples: Float32Array<ArrayBuffer>) {
  analyser.getFloatTimeDomainData(samples);
  let power = 0;
  for (const sample of samples) power += sample * sample;
  return Math.sqrt(power / samples.length);
}

export function captureSpeech(
  stream: MediaStream,
  analyser: AnalyserNode,
  signal: AbortSignal,
  { waitMs, speechMs, silenceMs }: { waitMs: number; speechMs: number; silenceMs: number },
  onLevel: (level: number) => void,
): Promise<Blob | null> {
  return new Promise((resolve, reject) => {
    const samples = new Float32Array(analyser.fftSize);
    const chunks: Blob[] = [];
    const waitingSince = performance.now();
    let recorder: MediaRecorder | null = null;
    let interval: number | undefined;
    let started = 0;
    let lastSound = 0;

    function cleanup() {
      window.clearInterval(interval);
      signal.removeEventListener("abort", cancel);
      onLevel(0);
    }

    function cancel() {
      cleanup();
      if (recorder?.state === "recording") recorder.stop();
      reject(signal.reason);
    }

    function poll() {
      if (!stream.active) {
        cleanup();
        reject(new Error("The microphone disconnected. Enable voice again to reconnect."));
        return;
      }
      const level = audioLevel(analyser, samples);
      onLevel(level);
      const now = performance.now();
      const sound = level > SPEECH_LEVEL;
      if (sound) lastSound = now;

      if (recorder) {
        if (now - lastSound >= silenceMs || now - started >= speechMs) {
          window.clearInterval(interval);
          if (recorder.state === "recording") recorder.stop();
        }
      } else if (sound) {
        try {
          const mimeType = MIME_TYPES.find((type) => MediaRecorder.isTypeSupported(type));
          const recording = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
          recorder = recording;
          recording.ondataavailable = (event) => { if (event.data.size) chunks.push(event.data); };
          recording.onerror = () => {
            cleanup();
            reject(new Error("The microphone stopped recording. Enable voice to try again."));
          };
          recording.onstop = () => {
            cleanup();
            const clip = new Blob(chunks, { type: recording.mimeType });
            resolve(clip.size ? clip : null);
          };
          recording.start();
          started = now;
        } catch {
          cleanup();
          reject(new Error("The microphone could not start recording."));
        }
      } else if (now - waitingSince >= waitMs) {
        cleanup();
        resolve(null);
      }
    }

    if (signal.aborted) {
      reject(signal.reason);
      return;
    }
    signal.addEventListener("abort", cancel, { once: true });
    interval = window.setInterval(poll, 24);
  });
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
      meter = window.setInterval(() => onLevel(audioLevel(analyser, samples)), 32);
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
