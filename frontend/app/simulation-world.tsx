"use client";

import { ArrowLeft, ArrowUp, BookOpen, ChevronLeft, ChevronRight, Pause, Play } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { TextbookSources } from "./citation-links";
import { narrateCoachText } from "./coach-microphone";
import { loadSimulation, simulationIntent, type SimulationLesson, type SimulationNarration } from "./simulation-lesson";
import { SimulationScene } from "./simulation-scene";
import styles from "./simulation-world.module.css";

const narrationError = "Narration couldn’t play. You can read the explanation here.";

export function SimulationWorld({ lesson: initialLesson, narration, onClose }: {
  lesson: SimulationLesson; narration?: SimulationNarration; onClose: () => void;
}) {
  const [lesson, setLesson] = useState(initialLesson);
  const [stepIndex, setStepIndex] = useState(0);
  const [playing, setPlaying] = useState(Boolean(narration && !narration.signal.aborted));
  const [speaking, setSpeaking] = useState(false);
  const [narrationRun, setNarrationRun] = useState(0);
  const [demonstrated, setDemonstrated] = useState(false);
  const [question, setQuestion] = useState("");
  const [loading, setLoading] = useState(false);
  const [sourcesOpen, setSourcesOpen] = useState(false);
  const [note, setNote] = useState("");
  const world = useRef<HTMLDialogElement>(null);
  const voiceMeter = useRef<HTMLSpanElement>(null);
  const voiceLevel = useRef(0);
  const manualAudio = useRef<AudioContext>(null);
  const questionRequest = useRef<AbortController>(null);
  const step = lesson.steps[stepIndex];

  useEffect(() => {
    const dialog = world.current;
    dialog?.showModal();
    function pauseWhenHidden() {
      if (document.visibilityState !== "hidden") return;
      setPlaying(false);
      setSpeaking(false);
    }
    document.addEventListener("visibilitychange", pauseWhenHidden);
    return () => {
      dialog?.close();
      document.removeEventListener("visibilitychange", pauseWhenHidden);
      questionRequest.current?.abort();
      questionRequest.current = null;
      const context = manualAudio.current;
      if (context && context.state !== "closed") void context.close().catch(() => {});
      manualAudio.current = null;
    };
  }, []);

  useEffect(() => {
    if (!playing) return;
    const sharedAudio = narration && !narration.signal.aborted ? narration.context : null;
    const context = sharedAudio ?? manualAudio.current;
    if (!context || context.state === "closed") {
      setPlaying(false);
      return;
    }
    const controller = new AbortController();
    const { signal } = controller;
    function stopSession() {
      controller.abort();
      setPlaying(false);
      setSpeaking(false);
    }
    function updateMeter(level: number) {
      voiceLevel.current = Math.min(1, level * 10);
      voiceMeter.current?.style.setProperty("--simulation-voice-level", voiceLevel.current.toFixed(2));
    }
    if (sharedAudio) narration?.signal.addEventListener("abort", stopSession, { once: true });

    void narrateCoachText(context, lesson, step.narration, signal, () => {
      setSpeaking(true);
      setNarrationRun((count) => count + 1);
      setDemonstrated(true);
    }, updateMeter).then((spoken) => {
      if (signal.aborted) return;
      setSpeaking(false);
      if (spoken && stepIndex < lesson.steps.length - 1) {
        setDemonstrated(false);
        setStepIndex(stepIndex + 1);
      } else {
        setPlaying(false);
        if (!spoken) setNote(narrationError);
      }
    }).catch(() => {
      if (signal.aborted) return;
      setPlaying(false);
      setSpeaking(false);
      setNote(narrationError);
    });

    return () => {
      narration?.signal.removeEventListener("abort", stopSession);
      controller.abort();
      updateMeter(0);
    };
  }, [lesson, narration, playing, step, stepIndex]);

  function changeStep(index: number) {
    if (index === stepIndex || loading) return;
    setNote("");
    setSpeaking(false);
    setDemonstrated(false);
    setStepIndex(index);
  }

  async function prepareAudio() {
    const sharedAudio = narration && !narration.signal.aborted ? narration.context : null;
    const context = sharedAudio ?? manualAudio.current ?? new AudioContext();
    if (!sharedAudio) manualAudio.current = context;
    await context.resume();
  }

  async function toggleNarration() {
    if (playing) {
      setPlaying(false);
      setSpeaking(false);
      return;
    }
    setNote("");
    try {
      await prepareAudio();
      if (document.visibilityState === "visible") setPlaying(true);
    } catch {
      setNote(narrationError);
    }
  }

  async function askQuestion(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const topic = simulationIntent(question, lesson.topic)?.topic ?? question.trim();
    if (questionRequest.current) return;
    if (topic.length < 3) {
      setNote("Enter a textbook question to change the scene.");
      return;
    }

    const controller = new AbortController();
    questionRequest.current = controller;
    setLoading(true);
    setPlaying(false);
    setSpeaking(false);
    setNote("");
    const readyToSpeak = prepareAudio().then(() => true, () => false);
    try {
      const next = await loadSimulation(lesson.classroom_id, lesson.book_id, topic, controller.signal, lesson.title);
      controller.signal.throwIfAborted();
      setLesson(next);
      setStepIndex(0);
      setDemonstrated(false);
      setQuestion("");
      setSourcesOpen(false);
      const audioReady = await readyToSpeak;
      controller.signal.throwIfAborted();
      if (audioReady && document.visibilityState === "visible") setPlaying(true);
    } catch (error) {
      if (!controller.signal.aborted) setNote(error instanceof Error ? error.message : "The studio couldn’t change the scene.");
    } finally {
      if (questionRequest.current === controller) {
        questionRequest.current = null;
        setLoading(false);
      }
    }
  }

  const sources = lesson.sources.filter((source) => step.source_ids.includes(source.id));

  return <dialog ref={world} className={styles.world} aria-labelledby="simulation-lesson-title" onCancel={(event) => {
    event.preventDefault();
    onClose();
  }}>
    <div className={styles.studio} data-environment={lesson.environment}>
      <header className={styles.header}>
        <div className={styles.title}>
          <span>Simulation World</span>
          <h2 id="simulation-lesson-title">{lesson.title}</h2>
        </div>
        <button type="button" className={styles.exit} onClick={onClose} autoFocus>
          <ArrowLeft size={17} aria-hidden /> Exit simulation
        </button>
      </header>
      <SimulationScene key={lesson.topic} visual={step.visual} historyEvent={step.history_event} evolutionVisual={step.evolution_visual}
        stepLabel={step.label} stepIndex={stepIndex}
        speaking={speaking} narrationRun={narrationRun} demonstrated={demonstrated} voiceMeter={(element) => {
          voiceMeter.current = element;
          element?.style.setProperty("--simulation-voice-level", voiceLevel.current.toFixed(2));
        }} />

      <div className={styles.console}>
        <section className={styles.caption} aria-label="Coach explanation">
          <div className={styles.stageHeading}>
            <h3>{step.label}</h3>
            <button className={styles.sourceButton} type="button" onClick={() => setSourcesOpen((open) => !open)}
              aria-expanded={sourcesOpen} aria-controls="simulation-sources"><BookOpen size={16} aria-hidden /> Sources</button>
          </div>
          <p aria-live="polite">{step.narration}</p>
          <div id="simulation-sources" className={styles.sources} hidden={!sourcesOpen}>
            {step.history_event && <blockquote className={styles.eventQuote}>{step.history_event.quote}</blockquote>}
            <TextbookSources sources={sources} prefix="simulation-source" />
          </div>
        </section>

        <div className={styles.toolbar}>
          <nav className={styles.controls} aria-label="Simulation stages">
            <button type="button" aria-label="Previous stage" disabled={loading || stepIndex === 0}
              onClick={() => changeStep(stepIndex - 1)}><ChevronLeft size={19} aria-hidden /></button>
            <ol className={styles.timeline}>
              {lesson.steps.map(({ label }, index) => <li key={index}>
                <button type="button" aria-label={`Stage ${index + 1}: ${label}`} title={label} disabled={loading}
                  aria-current={index === stepIndex ? "step" : undefined} onClick={() => changeStep(index)}>{index + 1}</button>
              </li>)}
            </ol>
            <button type="button" aria-label="Next stage" disabled={loading || stepIndex === lesson.steps.length - 1}
              onClick={() => changeStep(stepIndex + 1)}><ChevronRight size={19} aria-hidden /></button>
            <button type="button" className={styles.play} disabled={loading} onClick={() => void toggleNarration()}>
              {playing ? <Pause size={16} aria-hidden /> : <Play size={16} aria-hidden />}
              <span>{playing ? "Pause narration" : "Play explanation"}</span>
            </button>
          </nav>

          <form className={styles.question} onSubmit={(event) => void askQuestion(event)}>
            <input aria-label="Ask a textbook question" placeholder="Ask a question to change the scene…" value={question}
              maxLength={500} onChange={(event) => setQuestion(event.target.value)} />
            <button type="submit" aria-label="Change scene" disabled={loading || question.trim().length < 3}>
              <ArrowUp size={19} aria-hidden />
            </button>
          </form>
        </div>
        {(loading || note) && <p className={styles.status} role="status">{loading ? "Building your next scene…" : note}</p>}
      </div>
    </div>
  </dialog>;
}
