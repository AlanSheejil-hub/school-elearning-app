from functools import lru_cache
from io import BytesIO
from threading import Lock
from typing import Literal
import logging

import av
import numpy as np
from faster_whisper import WhisperModel
from fastapi import HTTPException

MAX_AUDIO_BYTES = 5 * 1024 * 1024
SAMPLE_RATE = 16000
MAX_AUDIO_SECONDS = 32
log = logging.getLogger(__name__)
model_lock = Lock()
SpeechLanguage = Literal["en", "ta", "mixed"]


@lru_cache(maxsize=1)
def load_model():
    return WhisperModel("small", device="cpu", compute_type="int8", cpu_threads=4)


def decode(data: bytes):
    if data.startswith(b"\x1aE\xdf\xa3"):
        container = "matroska"
    elif data.startswith(b"OggS"):
        container = "ogg"
    elif data[4:8] == b"ftyp":
        container = "mp4"
    elif data.startswith(b"RIFF") and data[8:12] == b"WAVE":
        container = "wav"
    else:
        raise HTTPException(422, "This audio format could not be recognized. Record again or type your question.")
    frames = []
    sample_count = 0
    try:
        with av.open(BytesIO(data), format=container) as audio:
            if not audio.streams.audio:
                raise HTTPException(422, "The recording has no audio track.")
            resampler = av.AudioResampler(format="s16", layout="mono", rate=SAMPLE_RATE)
            for frame in audio.decode(audio=0):
                for chunk in resampler.resample(frame):
                    sample_count += chunk.samples
                    if sample_count > MAX_AUDIO_SECONDS * SAMPLE_RATE:
                        raise HTTPException(413, "Record a question of 30 seconds or less.")
                    frames.append(chunk.to_ndarray().ravel())
            for chunk in resampler.resample(None):
                frames.append(chunk.to_ndarray().ravel())
    except (av.FFmpegError, ValueError, OSError) as exc:
        raise HTTPException(422, "The recording could not be read. Record the question again or type it.") from exc
    if sample_count < SAMPLE_RATE // 4:
        raise HTTPException(422, "The recording was too short. Try again or type your question.")
    return np.concatenate(frames).astype(np.float32) / 32768.0


def transcribe(data: bytes, language: SpeechLanguage = "en") -> str:
    waveform = decode(data)
    mixed = language == "mixed"
    try:
        with model_lock:
            model = load_model()
        segments, _ = model.transcribe(
            waveform, language=None if mixed else language, task="translate" if mixed else "transcribe",
            multilingual=mixed, beam_size=3, vad_filter=True, condition_on_previous_text=False,
        )
        text = " ".join(segment.text.strip() for segment in segments).strip()
    except (RuntimeError, OSError, ValueError) as exc:
        log.exception("Local transcription failed")
        raise HTTPException(503, "Speech recognition is unavailable. You can still type your question.") from exc
    if len(text) < 3:
        raise HTTPException(422, "No clear speech was detected. Try speaking again or type your question.")
    return text[:500]
