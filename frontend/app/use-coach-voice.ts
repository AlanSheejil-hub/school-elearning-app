"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api, type Source } from "./api-client";
import { createCoachCapture, narrateCoachText } from "./coach-microphone";
import { loadSimulation, simulationIntent, type SimulationLesson, type SimulationNarration } from "./simulation-lesson";
import type { TutorCatalog } from "./student-tutor";

type SharedBook = TutorCatalog["books"][number];
type Phase = "off" | "starting" | "armed" | "checking" | "listening" | "answering" | "speaking" | "simulation";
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

export function useCoachVoice(
  setCoachOpen: (open: boolean) => void,
  openSimulation: (lesson: SimulationLesson, narration: SimulationNarration) => void,
) {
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
    if (!navigator.mediaDevices?.getUserMedia || typeof AudioContext === "undefined" || typeof AudioWorkletNode === "undefined") {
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
      context = new AudioContext({ sampleRate: 16000 });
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
      const captureSpeech = await createCoachCapture(context, stream);
      signal.throwIfAborted();
      const tracks = stream.getAudioTracks();
      let previousTopic: { book: string; topic: string } | undefined;

      while (!signal.aborted) {
        setPhase("armed");
        for (const track of tracks) track.enabled = true;
        const wakeAudio = await captureSpeech(signal, wakeWindow, updateMeter);
        if (!wakeAudio) continue;
        const textbook = selectedBook.current ?? book;
        setPhase("checking");
        let questionWaitStart: number | null = null;
        const buffer = new AbortController();
        const discardBuffer = () => buffer.abort();
        signal.addEventListener("abort", discardBuffer, { once: true });
        const bufferedQuestion = captureSpeech(buffer.signal,
          { ...questionWindow, waitFrom: () => questionWaitStart }, updateMeter,
        ).then((clip) => ({ clip }), (error: unknown) => ({ error }));

        let question: string;
        try {
          const wake = await api<{ activated: boolean; question: string }>("student-coach-wake", {
            method: "POST", body: recordingForm(textbook, wakeAudio), signal,
          });
          signal.throwIfAborted();
          if (!wake.activated) {
            setNote("I didn’t recognize the wake phrase. Say “Hey Coach” to try again.");
            continue;
          }

          setNote("");
          setReply(null);
          setCoachOpen(true);
          question = wake.question.trim();
          if (question.length < 3) {
            setPhase("listening");
            questionWaitStart = performance.now();
            const buffered = await bufferedQuestion;
            signal.throwIfAborted();
            if ("error" in buffered) throw buffered.error;
            if (!buffered.clip) {
              setNote("I didn’t hear a question. Say “Hey Coach” to try again.");
              continue;
            }
            for (const track of tracks) track.enabled = false;
            setPhase("answering");
            const body = recordingForm(textbook, buffered.clip);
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
        } finally {
          signal.removeEventListener("abort", discardBuffer);
          discardBuffer();
          for (const track of tracks) track.enabled = false;
        }

        setPhase("answering");
        const textbookKey = coachBookKey(textbook);
        const simulation = simulationIntent(question, previousTopic?.book === textbookKey ? previousTopic.topic : undefined);
        if (simulation) {
          if (simulation.topic.length < 3) {
            setNote("What textbook topic would you like to see in a simulation?");
            continue;
          }
          try {
            const lesson = await loadSimulation(textbook.classroom_id, textbook.id, simulation.topic, signal);
            signal.throwIfAborted();
            previousTopic = { book: textbookKey, topic: simulation.topic };
            setPhase("simulation");
            const narrationContext = context;
            await new Promise<void>((resolve) => {
              function finish() {
                signal.removeEventListener("abort", finish);
                resolve();
              }
              signal.addEventListener("abort", finish, { once: true });
              openSimulation(lesson, { context: narrationContext, signal, finish });
            });
          } catch (error) {
            if (!signal.aborted) setNote((error as Error).message);
          }
          continue;
        }

        const answer = await api<Omit<CoachReply, "question">>("student-tutor", {
          method: "POST", signal, headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ classroom_id: textbook.classroom_id, book_id: textbook.id, question, language: "en" }),
        });
        signal.throwIfAborted();
        previousTopic = { book: textbookKey, topic: question };
        setReply({ ...answer, question });
        const spoken = await narrateCoachText(context, { classroom_id: textbook.classroom_id, book_id: textbook.id },
          answer.answer, signal, () => setPhase("speaking"), updateMeter);
        signal.throwIfAborted();
        if (!spoken) setNote("The spoken reply couldn’t play. You can read the answer above.");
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
