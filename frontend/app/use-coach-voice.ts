"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api, type Source } from "./api-client";
import { captureSpeech, playCoachAudio, speakCoachAnswer } from "./coach-microphone";
import type { TutorCatalog } from "./student-tutor";

type SharedBook = TutorCatalog["books"][number];
type Phase = "off" | "starting" | "armed" | "checking" | "listening" | "answering" | "speaking";
type CoachReply = { question: string; answer: string; sources: Source[] };

const wakeWindow = { waitMs: 25000, speechMs: 9000, silenceMs: 720 };
const questionWindow = { waitMs: 13000, speechMs: 25000, silenceMs: 950 };

function recordingForm(book: SharedBook, clip: Blob) {
  const body = new FormData();
  body.set("classroom_id", book.classroom_id);
  body.set("book_id", book.id);
  body.set("file", clip, "coach-audio");
  return body;
}

export function coachBookKey(book: SharedBook) {
  return `${book.classroom_id}/${book.id}`;
}

export function useCoachVoice(setCoachOpen: (open: boolean) => void) {
  const [phase, setPhase] = useState<Phase>("off");
  const [books, setBooks] = useState<SharedBook[]>([]);
  const [bookKey, setBookKey] = useState("");
  const [note, setNote] = useState("");
  const [reply, setReply] = useState<CoachReply | null>(null);
  const session = useRef<AbortController>(null);
  const selectedBook = useRef<SharedBook>(null);
  const meter = useRef<HTMLElement>(null);

  function updateMeter(level: number) {
    const strength = Math.min(1, Math.max(0, level - 0.006) * 12);
    meter.current?.style.setProperty("--coach-voice-level", strength.toFixed(2));
  }

  const disable = useCallback(() => {
    const current = session.current;
    if (!current) return;
    current.abort();
    session.current = null;
    setPhase("off");
  }, []);

  useEffect(() => {
    function stopWhenHidden() {
      if (document.visibilityState === "hidden") disable();
    }
    document.addEventListener("visibilitychange", stopWhenHidden);
    window.addEventListener("pagehide", disable);
    return () => {
      document.removeEventListener("visibilitychange", stopWhenHidden);
      window.removeEventListener("pagehide", disable);
      session.current?.abort();
      session.current = null;
    };
  }, [disable]);

  function selectBook(key: string) {
    const book = books.find((item) => coachBookKey(item) === key);
    if (!book) return;
    selectedBook.current = book;
    setBookKey(key);
    setReply(null);
  }

  async function enable() {
    if (session.current) return;
    setNote("");
    setReply(null);
    if (!navigator.mediaDevices?.getUserMedia || typeof AudioContext === "undefined" || typeof MediaRecorder === "undefined") {
      setNote("Voice activation is unavailable in this browser. You can type in AI Personal Tutor.");
      return;
    }

    const controller = new AbortController();
    const { signal } = controller;
    session.current = controller;
    setPhase("starting");
    let context: AudioContext | undefined;
    let stream: MediaStream | undefined;
    const release = () => {
      stream?.getTracks().forEach((track) => track.stop());
      if (context && context.state !== "closed") void context.close().catch(() => {});
      updateMeter(0);
    };
    signal.addEventListener("abort", release, { once: true });

    try {
      context = new AudioContext();
      await context.resume();
      const catalog = await api<TutorCatalog & { service_error: string | null }>("student-tutor", { signal });
      signal.throwIfAborted();
      const book = catalog.books.find((item) => coachBookKey(item) === bookKey) ?? catalog.books[0];
      setBooks(catalog.books);
      if (!book) throw new Error("Ask your teacher to share a textbook before using voice questions.");
      if (catalog.service_error) throw new Error(catalog.service_error);
      setBookKey(coachBookKey(book));
      selectedBook.current = book;

      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, autoGainControl: true } });
      signal.throwIfAborted();
      const analyser = context.createAnalyser();
      analyser.fftSize = 1024;
      const source = context.createMediaStreamSource(stream);
      source.connect(analyser);
      const tracks = stream.getAudioTracks();

      while (!signal.aborted) {
        setPhase("armed");
        for (const track of tracks) track.enabled = true;
        const wakeAudio = await captureSpeech(stream, analyser, signal, wakeWindow, updateMeter);
        if (!wakeAudio) continue;
        for (const track of tracks) track.enabled = false;
        const textbook = selectedBook.current ?? book;
        setPhase("checking");
        const wake = await api<{ activated: boolean; question: string }>("student-coach-wake", {
          method: "POST", body: recordingForm(textbook, wakeAudio), signal,
        });
        signal.throwIfAborted();
        if (!wake.activated) continue;

        setNote("");
        setReply(null);
        setCoachOpen(true);
        let question = wake.question.trim();
        if (question.length < 3) {
          setPhase("listening");
          for (const track of tracks) track.enabled = true;
          const questionAudio = await captureSpeech(stream, analyser, signal, questionWindow, updateMeter);
          for (const track of tracks) track.enabled = false;
          if (!questionAudio) {
            setNote("I didn’t hear a question. Say “Hey Coach” to try again.");
            continue;
          }
          setPhase("answering");
          const body = recordingForm(textbook, questionAudio);
          body.set("allow_silence", "true");
          const transcription = await api<{ text: string }>("student-transcribe", {
            method: "POST", body, signal,
          });
          signal.throwIfAborted();
          question = transcription.text.trim();
          if (question.length < 3) {
            setNote("I didn’t hear a clear question. Say “Hey Coach” to try again.");
            continue;
          }
        }

        setPhase("answering");
        const answer = await api<Omit<CoachReply, "question">>("student-tutor", {
          method: "POST", signal, headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ classroom_id: textbook.classroom_id, book_id: textbook.id, question, language: "en" }),
        });
        signal.throwIfAborted();
        setReply({ ...answer, question });
        const startSpeaking = () => setPhase("speaking");
        try {
          const audio = await fetch("/api/student-coach-speech", {
            method: "POST", signal, headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ classroom_id: textbook.classroom_id, book_id: textbook.id, text: answer.answer }),
          });
          if (!audio.ok) throw new Error("Coach audio is unavailable.");
          await playCoachAudio(context, await audio.arrayBuffer(), signal, startSpeaking, updateMeter);
        } catch {
          signal.throwIfAborted();
          const spoken = await speakCoachAnswer(answer.answer, signal, () => {
            startSpeaking();
            updateMeter(0.055);
          });
          signal.throwIfAborted();
          updateMeter(0);
          if (!spoken) setNote("The spoken reply couldn’t play. You can read the answer above.");
        }
      }
    } catch (failure) {
      if (!signal.aborted) {
        setNote(failure instanceof DOMException && failure.name === "NotAllowedError"
          ? "Allow microphone access to use voice activation."
          : (failure as Error).message);
      }
    } finally {
      signal.removeEventListener("abort", release);
      release();
      if (session.current === controller) {
        session.current = null;
        setPhase("off");
      }
    }
  }

  return { phase, books, bookKey, note, reply, enable, disable, selectBook, meter };
}

export type CoachVoice = ReturnType<typeof useCoachVoice>;
