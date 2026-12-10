"use client";

import { BookOpenText, Headphones, LoaderCircle, Mic, Send, Square, Volume2 } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { api, locationLabel, type Source } from "./api-client";
import { loadSimulation, simulationIntent, type SimulationLesson } from "./simulation-lesson";

type Reply = { answer: string; sources: Source[] };
type TutorLanguage = "en" | "ta";
type RecordingLanguage = TutorLanguage | "mixed";
type Turn = Reply & { question: string; language: TutorLanguage };
type Phase = "idle" | "requesting" | "recording" | "transcribing" | "answering";
const modes = [
  { id: "explain", label: "Explain a concept", placeholder: "What would you like me to explain?", tamil: "எதை விளக்க வேண்டும்?" },
  { id: "hint", label: "Give me a hint", placeholder: "Which question are you working on?", tamil: "எந்தக் கேள்விக்கு உதவி வேண்டும்?" },
  { id: "check", label: "Check my work", placeholder: "Type the question and show your reasoning", tamil: "கேள்வியையும் உங்கள் பதிலையும் உள்ளிடுங்கள்" },
] as const;
type TutorMode = (typeof modes)[number]["id"];
const phaseText: Record<Phase, string> = {
  idle: "",
  requesting: "Waiting for microphone permission…",
  recording: "Recording. Select Stop recording when you finish.",
  transcribing: "Transcribing your recording…",
  answering: "Looking up textbook passages…",
};
const languageNames: Record<TutorLanguage, string> = { en: "English", ta: "Tamil" };

export function VoiceTutor({ subject, bookId, grade, ready, classroomId, onUseAudio, onOpenSimulation }: {
  subject: string; bookId: string; grade: string; ready: boolean; classroomId?: string; onUseAudio?: () => void;
  onOpenSimulation?: (lesson: SimulationLesson) => void;
}) {
  const [question, setQuestion] = useState("");
  const [turns, setTurns] = useState<Turn[]>([]);
  const [phase, setPhase] = useState<Phase>("idle");
  const [error, setError] = useState("");
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [language, setLanguage] = useState<RecordingLanguage>("en");
  const [autoPlay, setAutoPlay] = useState(false);
  const [speaking, setSpeaking] = useState<number | null>(null);
  const [mode, setMode] = useState<TutorMode>("explain");
  const lifetime = useRef<AbortController>(null);
  const capture = useRef<MediaRecorder>(null);
  const timer = useRef<number>(null);
  const utterance = useRef<SpeechSynthesisUtterance>(null);
  const transcript = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const previousTopic = useRef("");
  const voiceFor = (code: TutorLanguage) => voices.find((item) => item.lang.toLowerCase().split(/[-_]/)[0] === code);
  const answerLanguage = language === "ta" ? "ta" : "en";
  const currentVoice = voiceFor(answerLanguage);
  const modeInfo = modes.find((item) => item.id === mode);

  useEffect(() => {
    const controller = new AbortController();
    lifetime.current = controller;
    const synthesis = window.speechSynthesis;
    function findVoice() {
      setVoices(synthesis?.getVoices().filter((item) => item.localService) ?? []);
    }
    findVoice();
    synthesis?.addEventListener("voiceschanged", findVoice);
    return () => {
      controller.abort();
      const current = capture.current;
      if (current && current.state !== "inactive") current.stop();
      current?.stream.getTracks().forEach((track) => track.stop());
      if (timer.current !== null) window.clearTimeout(timer.current);
      if (utterance.current) synthesis?.cancel();
      synthesis?.removeEventListener("voiceschanged", findVoice);
    };
  }, []);

  useEffect(() => {
    const current = transcript.current;
    if (current) current.scrollTop = current.scrollHeight;
  }, [turns, phase]);

  function stopSpeech() {
    const current = utterance.current;
    if (current) {
      utterance.current = null;
      window.speechSynthesis?.cancel();
    }
    setSpeaking(null);
  }

  function play(answer: string, index: number, answerLanguage: TutorLanguage) {
    stopSpeech();
    const voice = voiceFor(answerLanguage);
    if (!voice) return;
    onUseAudio?.();
    const message = new SpeechSynthesisUtterance(answer);
    message.voice = voice;
    message.lang = voice.lang;
    const finish = () => {
      if (utterance.current !== message) return;
      utterance.current = null;
      setSpeaking(null);
    };
    message.onend = finish;
    message.onerror = () => {
      if (utterance.current !== message) return;
      finish();
      setError("Voice playback could not start. You can read the answer below.");
    };
    utterance.current = message;
    setSpeaking(index);
    window.speechSynthesis.speak(message);
  }

  async function startRecording() {
    const signal = lifetime.current?.signal;
    if (!signal || phase !== "idle") return;
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setError("Microphone recording is unavailable in this browser. Type your question instead.");
      return;
    }
    onUseAudio?.();
    stopSpeech();
    setError("");
    setPhase("requesting");
    let stream: MediaStream | undefined;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (signal.aborted) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      const mimeType = ["audio/webm;codecs=opus", "audio/mp4", "audio/ogg;codecs=opus"]
        .find((type) => MediaRecorder.isTypeSupported(type));
      const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      const chunks: Blob[] = [];
      let failed = false;
      capture.current = recorder;
      recorder.ondataavailable = (event) => {
        if (event.data.size) chunks.push(event.data);
      };
      recorder.onerror = () => {
        failed = true;
        if (signal.aborted) return;
        setError("The microphone stopped recording. Try again or type your question.");
        setPhase("idle");
      };
      recorder.onstop = async () => {
        if (timer.current !== null) window.clearTimeout(timer.current);
        recorder.stream.getTracks().forEach((track) => track.stop());
        if (capture.current === recorder) capture.current = null;
        if (signal.aborted || failed) return;
        setPhase("transcribing");
        try {
          const body = new FormData();
          body.set("file", new Blob(chunks, { type: recorder.mimeType }), "question-audio");
          if (classroomId) {
            body.set("classroom_id", classroomId);
            body.set("book_id", bookId);
            body.set("language", language);
          }
          const result = await api<{ text: string }>(classroomId ? "student-transcribe" : "transcribe", { method: "POST", body, signal });
          if (!signal.aborted) setQuestion(result.text);
        } catch (failure) {
          if (!signal.aborted) setError((failure as Error).message);
        } finally {
          if (!signal.aborted) {
            setPhase("idle");
            window.requestAnimationFrame(() => input.current?.focus());
          }
        }
      };
      recorder.start();
      timer.current = window.setTimeout(() => {
        if (recorder.state === "recording") recorder.stop();
      }, 30000);
      setPhase("recording");
    } catch {
      stream?.getTracks().forEach((track) => track.stop());
      if (signal.aborted) return;
      setError("The microphone could not be opened. Check browser permissions or type your question.");
      setPhase("idle");
    }
  }

  async function ask(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const nextQuestion = question.trim();
    const signal = lifetime.current?.signal;
    if (!signal || !ready || phase !== "idle" || nextQuestion.length < 3) return;
    stopSpeech();
    setError("");
    setPhase("answering");
    try {
      if (classroomId && onOpenSimulation) {
        const simulation = simulationIntent(nextQuestion, previousTopic.current);
        if (simulation) {
          if (simulation.topic.length < 3) throw new Error("What textbook topic would you like to see in a simulation?");
          onUseAudio?.();
          const lesson = await loadSimulation(classroomId, bookId, simulation.topic, signal);
          if (!signal.aborted) {
            previousTopic.current = simulation.topic;
            setQuestion("");
            onOpenSimulation(lesson);
          }
          return;
        }
      }
      const context = classroomId ? { classroom_id: classroomId, book_id: bookId, mode, language }
        : { subject, book_id: bookId || null, grade };
      const reply = await api<Reply>(classroomId ? "student-tutor" : "tutor", {
        method: "POST", signal, headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...context, question: nextQuestion,
          history: turns.slice(-3).map(({ question: previous, answer }) => ({ question: previous, answer })),
        }),
      });
      if (signal.aborted) return;
      previousTopic.current = nextQuestion;
      setTurns((current) => [...current, { ...reply, question: nextQuestion, language: answerLanguage }]);
      setQuestion("");
      if (autoPlay) play(reply.answer, turns.length, answerLanguage);
    } catch (failure) {
      if (!signal.aborted) setError((failure as Error).message);
    } finally {
      if (!signal.aborted) setPhase("idle");
    }
  }

  return (
    <section className="panel voice-panel" aria-labelledby="voice-heading">
      <div className="panel-heading">
        <span className="heading-icon muted"><Headphones size={19} aria-hidden /></span>
        <div><h2 id="voice-heading">{classroomId ? "Study conversation" : "Ask your textbook"}</h2>
          <p>{classroomId ? "Ask about your textbook, or ask to see a topic in a simulation."
            : "Ask in English and review the answer and its sources."}</p></div>
        {classroomId && <div className="voice-languages" role="group" aria-label="Tutor language">
          <button type="button" aria-pressed={language === "en"} disabled={phase !== "idle"}
            onClick={() => { stopSpeech(); setLanguage("en"); }}>English</button>
          <button type="button" lang="ta" aria-label="Tamil" aria-pressed={language === "ta"} disabled={phase !== "idle"}
            onClick={() => { stopSpeech(); setLanguage("ta"); }}>தமிழ்</button>
          <button type="button" aria-pressed={language === "mixed"} disabled={phase !== "idle"}
            onClick={() => { stopSpeech(); setLanguage("mixed"); }}>Tamil + English → English</button>
        </div>}
      </div>
      <div className="voice-transcript" ref={transcript} role="log" aria-label="Tutor conversation">
        {!turns.length && <div className="voice-empty">
          <span className="empty-icon"><BookOpenText size={29} aria-hidden /></span>
          <p>Ask a question about the selected textbook.</p>
        </div>}
        {turns.map((turn, index) => <div className="voice-turn" key={index}>
          <p className="voice-question"><span className="sr-only">You: </span><span lang={turn.language}>{turn.question}</span></p>
          <div className="voice-reply">
            <p><span className="sr-only">Tutor: </span><span lang={turn.language}>{turn.answer}</span></p>
            {voiceFor(turn.language) && <button type="button" className="button secondary voice-listen"
              onClick={() => speaking === index ? stopSpeech() : play(turn.answer, index, turn.language)}>
              {speaking === index ? <Square size={15} aria-hidden /> : <Volume2 size={16} aria-hidden />}
              {speaking === index ? "Stop playback" : "Listen"}
            </button>}
            {!!turn.sources.length && <div className="voice-sources" aria-label="Textbook sources">
              {turn.sources.map((source) => <details key={source.id}>
                <summary>{source.title} <span>{locationLabel(source)}</span></summary>
                <p>{source.text}</p>
              </details>)}
            </div>}
          </div>
        </div>)}
      </div>
      <form className="voice-composer" onSubmit={ask}>
        {!ready && <p className="message">The tutor needs an indexed book and a configured AI provider.</p>}
        {error && <p className="message error" role="alert">{error}</p>}
        {classroomId && <div className="tutor-modes" role="group" aria-label="How should the tutor help?">
          {modes.map((item) => <button type="button" className="button secondary" key={item.id}
            disabled={phase !== "idle"} aria-pressed={mode === item.id} onClick={() => setMode(item.id)}>{item.label}</button>)}
        </div>}
        <label htmlFor="voice-question">Your question</label>
        <textarea ref={input} id="voice-question" rows={2} value={question} maxLength={500} lang={answerLanguage}
          disabled={!ready || phase !== "idle"} onChange={(event) => setQuestion(event.target.value)}
          placeholder={classroomId ? (language === "ta" ? modeInfo?.tamil : modeInfo?.placeholder)
            : "Type a question or record it here"} />
        <div className="voice-actions">
          <button type="button" className={phase === "recording" ? "button voice-stop" : "button secondary"}
            disabled={!ready || (phase !== "idle" && phase !== "recording")}
            onClick={() => {
              if (phase === "recording") {
                if (capture.current?.state === "recording") capture.current.stop();
              } else {
                void startRecording();
              }
            }}>
            {phase === "recording" ? <Square size={17} aria-hidden /> : <Mic size={17} aria-hidden />}
            {phase === "recording" ? "Stop recording" : "Record question"}
          </button>
          <button className="button primary" disabled={!ready || phase !== "idle" || question.trim().length < 3}>
            {phase === "answering" ? <LoaderCircle size={17} className="spin" aria-hidden /> : <Send size={17} aria-hidden />}
            Ask tutor
          </button>
        </div>
        <p className="voice-status" role="status">{phaseText[phase]}</p>
        {currentVoice ? <label className="voice-autoplay">
          <input type="checkbox" checked={autoPlay} onChange={(event) => setAutoPlay(event.target.checked)} />
          Read answers aloud
        </label> : <p className="voice-help">Install a local {languageNames[answerLanguage]} voice on this device to hear answers aloud.</p>}
      </form>
    </section>
  );
}
