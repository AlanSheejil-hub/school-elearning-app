"use client";

import { ArrowRight, Check, ChevronDown, ClipboardList, GraduationCap, Headphones, LibraryBig, LoaderCircle, LogOut, Mic, MicOff, Network, RotateCcw, Volume2, Zap } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { api, locationLabel, type Source } from "./api-client";
import { TextbookSources } from "./citation-links";
import { MindMap, type MindMapBranch } from "./mind-map";
import { SelectField } from "./select-field";
import type { Account } from "./sign-in";
import { StudentTutor } from "./student-tutor";
import { earnedQuizXP, StudentProgress } from "./student-progress";
import coachAvatar from "./study-coach.webp";
import { coachBookKey, useCoachVoice, type CoachVoice } from "./use-coach-voice";
import type { SimulationLesson, SimulationNarration } from "./simulation-lesson";
import { SimulationWorld } from "./simulation-world";

export type PublishableQuestion = { question: string; choices: string[]; correct_choice: number; source_ids: number[] };
type Question = Pick<PublishableQuestion, "question" | "choices">;
type Classroom = { id: string; name: string };
type MaterialSummary = { id: string; classroom_id: string; title: string; subject: string; grade: string };
type Summary = MaterialSummary & {
  question_count: number;
  score: number | null; submitted_at: string | null; submissions: number | null;
};
type Dashboard = { classes: Classroom[]; assignments: Summary[]; mind_maps: MaterialSummary[] };
type Feedback = {
  answers: number[]; score: number; submitted_at: string;
  review: Pick<PublishableQuestion, "correct_choice" | "source_ids">[];
  sources: Source[];
};
type Assignment = {
  id: string; title: string; subject: string; grade: string; questions: Question[];
  feedback?: Feedback | null;
  results?: { name: string; score: number; submitted_at: string }[];
  missed_counts?: number[];
};
type PublishedMindMap = Omit<MaterialSummary, "classroom_id"> & { branches: MindMapBranch[]; sources: Source[] };
type MaterialSelection = { id: string; kind: "quiz"; practice?: boolean } | { id: string; kind: "mind-map" };
type Publication = { kind: "quiz"; questions: PublishableQuestion[] } | { kind: "mind-map"; branches: MindMapBranch[] };
const letters = ["A", "B", "C", "D"];

type CoachSuggestion = { comment: ReactNode; action?: { label: string; selection: MaterialSelection } };

function studySuggestion({ assignments, mind_maps }: Dashboard): CoachSuggestion {
  const latest = assignments.reduce<Summary | undefined>((previous, quiz) => {
    if (quiz.score === null || !quiz.submitted_at) return previous;
    if (!previous?.submitted_at || Date.parse(quiz.submitted_at) > Date.parse(previous.submitted_at)) return quiz;
    return previous;
  }, undefined);

  if (latest && latest.score !== null && latest.score < latest.question_count) {
    const missed = latest.question_count - latest.score;
    return {
      comment: <>You got {latest.score} of {latest.question_count} right on <strong>{latest.title}</strong>. Let’s try the {missed === 1 ? "question" : `${missed} questions`} you missed.</>,
      action: { label: "Practice my mistakes", selection: { id: latest.id, kind: "quiz", practice: true } },
    };
  }

  const nextQuiz = assignments.find((quiz) => !quiz.submitted_at);
  const success = latest ? <>You got all {latest.question_count} right on <strong>{latest.title}</strong>. </> : null;
  if (nextQuiz) {
    return {
      comment: <>{success}Try <strong>{nextQuiz.title}</strong> next.</>,
      action: { label: "Start quiz", selection: { id: nextQuiz.id, kind: "quiz" } },
    };
  }
  const mindMap = mind_maps[0];
  if (mindMap) {
    return {
      comment: <>{success}Open <strong>{mindMap.title}</strong> and try explaining one branch in your own words.</>,
      action: { label: "Open mind map", selection: { id: mindMap.id, kind: "mind-map" } },
    };
  }
  if (latest) {
    return {
      comment: <>{success}Pick one answer and explain why it’s correct.</>,
      action: { label: "Review quiz", selection: { id: latest.id, kind: "quiz" } },
    };
  }
  return { comment: "Hi! I’ll suggest what to practice after you finish your first classroom quiz." };
}

const coachVoiceStatus: Record<CoachVoice["phase"], string> = {
  off: "", starting: "Preparing microphone…", armed: "Say “Hey Coach”", checking: "Checking wake phrase…",
  listening: "Listening… Ask your question.", answering: "Looking up the answer…", speaking: "Reading the answer aloud…",
  simulation: "Listening will resume when you exit the simulation.",
};

function StudentCoach({ dashboard, open, onOpenChange, onOpen, voice }: {
  dashboard: Dashboard; open: boolean; onOpenChange: (open: boolean) => void;
  onOpen: (selection: MaterialSelection) => void; voice: CoachVoice;
}) {
  const launcher = useRef<HTMLButtonElement>(null);
  const [footerHeight, setFooterHeight] = useState(0);
  const { comment, action } = studySuggestion(dashboard);
  const voiceOn = voice.phase !== "off";
  const asking = voice.phase === "listening" || voice.phase === "answering";
  const showStudyComment = !voice.reply && !asking;
  const replyKey = voice.reply?.question ?? (action ? `${action.selection.id}:${action.label}` : "welcome");

  useEffect(() => {
    const element = voice.meter.current;
    if (!element) return;
    const measure = () => setFooterHeight(element.offsetHeight);
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    measure();
    return () => observer.disconnect();
  }, [voice.meter]);

  function closeComment() {
    onOpenChange(false);
    launcher.current?.focus();
  }

  return <>
    <div className="student-coach-space" style={{ height: footerHeight }} aria-hidden />
    <footer ref={voice.meter} className="student-coach" data-voice-phase={voice.phase} aria-label="Study coach" onKeyDown={(event) => {
      if (open && event.key === "Escape") closeComment();
    }}>
      <div className="student-coach-dock">
        {voiceOn && <button type="button" className="button secondary student-coach-mute" onClick={voice.disable}>
          <MicOff size={16} aria-hidden /> Turn off voice
        </button>}
        <button ref={launcher} type="button" className="student-coach-launcher" aria-controls="student-coach-message"
          aria-expanded={open} aria-label={open ? "Hide study coach comment" : "Show study coach comment"}
          onClick={() => onOpenChange(!open)}>
          <span className="student-coach-mascot" key={open ? replyKey : "closed"}>
            <img src={coachAvatar.src} width={72} height={72} alt="" />
            <span className="student-coach-mouth" aria-hidden="true" />
          </span>
          <span className="student-coach-signal" aria-hidden="true"><span /><span /><span /></span>
        </button>
      </div>
      <section id="student-coach-message" className="student-coach-message" hidden={!open} aria-labelledby="student-coach-title">
        <div className="student-coach-heading">
          <h2 id="student-coach-title">Study coach</h2>
          <button type="button" className="icon-button" aria-label="Minimize coach comment" onClick={closeComment}>
            <ChevronDown size={18} aria-hidden />
          </button>
        </div>
        {voiceOn && <p className="student-coach-voice-status" role="status">
          {voice.phase === "speaking" ? <Volume2 size={16} aria-hidden /> : <Mic size={16} aria-hidden />}
          {coachVoiceStatus[voice.phase]}
        </p>}
        <div aria-live="polite">
          {voice.reply && <div className="student-coach-comment student-coach-voice-reply">
            <p><strong>You asked</strong> {voice.reply.question}</p>
            <p>{voice.reply.answer}</p>
            <ReviewSources ids={voice.reply.sources.map((source) => source.id)} sources={voice.reply.sources} />
          </div>}
          {showStudyComment && <div className="student-coach-reply" key={replyKey}>
            <span className="student-coach-typing" aria-hidden="true"><span /><span /><span /></span>
            <p className="student-coach-comment">{comment}</p>
            {action && <button type="button" className="button primary" onClick={() => onOpen(action.selection)}>
              {action.label} <ArrowRight size={16} aria-hidden />
            </button>}
          </div>}
        </div>
        {voice.note && <p className="student-coach-voice-note" role="status">{voice.note}</p>}
        {voiceOn && voice.books.length > 0 && <label className="student-coach-book">
          Textbook
          {voice.books.length === 1 ? <strong>{voice.books[0].title}</strong> : <select value={voice.bookKey}
            disabled={voice.phase !== "armed"} onChange={(event) => voice.selectBook(event.target.value)}>
            {voice.books.map((book) => <option key={coachBookKey(book)} value={coachBookKey(book)}>{book.title}</option>)}
          </select>}
        </label>}
        {!voiceOn && <div className="student-coach-voice-controls">
          <button type="button" className="button secondary" aria-describedby="coach-voice-help" onClick={() => void voice.enable()}>
            <Mic size={16} aria-hidden /> Enable voice
          </button>
          <p id="coach-voice-help">Say “Hey Coach” in English. Lesson Studio checks short audio clips on its server while this tab is active.</p>
        </div>}
      </section>
    </footer>
  </>;
}

export function PublishMaterial({ title, subject, grade, material, sources, requestId, onPublished }: {
  title: string; subject: string; grade: string; material: Publication; sources: Source[];
  requestId: string;
  onPublished: () => void;
}) {
  const [classes, setClasses] = useState<Classroom[]>([]);
  const [classId, setClassId] = useState("");
  const [busy, setBusy] = useState(false);
  const [published, setPublished] = useState(false);
  const [error, setError] = useState("");
  const { kind, ...content } = material;
  const label = kind === "quiz" ? "Publish quiz" : "Publish mind map";

  useEffect(() => {
    const controller = new AbortController();
    void api<Dashboard>("classroom", { signal: controller.signal }).then((data) => {
      setClasses(data.classes);
      setClassId(data.classes[0]?.id ?? "");
    }).catch((failure) => {
      if (!controller.signal.aborted) setError((failure as Error).message);
    });
    return () => controller.abort();
  }, []);

  async function publish() {
    if (!classId || published || busy) return;
    setBusy(true);
    setError("");
    try {
      await api(`publish-${kind}`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ classroom_id: classId, request_id: requestId, title, subject, grade, sources, ...content }),
      });
      setPublished(true);
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return <section className="publish-material" aria-label={label}>
    {error && <p className="message error" role="alert">{error}</p>}
    {published ? <div className="publish-success" role="status">
      <span><Check size={17} aria-hidden /> Published to {classes.find((item) => item.id === classId)?.name}</span>
      <button type="button" className="text-button" onClick={onPublished}>View classroom</button>
    </div> : <div className="publish-controls">
      <SelectField label="Publish to classroom" value={classId} icon={LibraryBig} placeholder="No classroom available"
        disabled={busy || !classes.length} options={classes.map((item) => ({ value: item.id, label: item.name }))}
        onChange={setClassId} />
      <button type="button" className="button primary" onClick={() => void publish()} disabled={busy || !classId}>
        {busy ? "Publishing…" : label}
      </button>
    </div>}
  </section>;
}

function AssignmentReview({ assignment, feedback, startInPractice }: {
  assignment: Assignment; feedback: Feedback; startInPractice: boolean;
}) {
  const missed = assignment.questions.map((_, index) => index)
    .filter((index) => feedback.answers[index] !== feedback.review[index].correct_choice);
  const [practice, setPractice] = useState(startInPractice && missed.length > 0);
  const [choices, setChoices] = useState<Record<number, number>>({});
  const [graded, setGraded] = useState(false);
  return <>
    <div className="assignment-score">
      <div><strong>{feedback.score} / {assignment.questions.length}</strong><span>Correct answers</span></div>
      <span className="assignment-reward"><Zap size={16} aria-hidden /> {earnedQuizXP(feedback.score)} XP earned</span>
    </div>
    {missed.length > 0 && <button type="button" className="button primary practice-launch" onClick={() => {
      setPractice(!practice); setChoices({}); setGraded(false);
    }}>{practice ? "Back to quiz review" : "Practice my mistakes"}</button>}
    {practice ? <div className="assignment-practice">
      <h3>Practice missed questions</h3>
      <form onSubmit={(event) => { event.preventDefault(); if (Object.keys(choices).length === missed.length) setGraded(true); }}>
        {missed.map((index) => <div key={index}>
          <AssignmentQuestion item={assignment.questions[index]} name={`practice-${index}`} selected={choices[index]}
            correct={graded ? feedback.review[index].correct_choice : undefined} disabled={graded}
            onSelect={(choice) => setChoices((current) => ({ ...current, [index]: choice }))} />
          <ReviewSources ids={feedback.review[index].source_ids} sources={feedback.sources} />
        </div>)}
        <div className="assignment-actions">
          {graded ? <>
            <p role="status">{missed.filter((index) => choices[index] === feedback.review[index].correct_choice).length} of {missed.length} correct in practice</p>
            <button type="button" className="button secondary" onClick={() => { setChoices({}); setGraded(false); }}>
              <RotateCcw size={16} aria-hidden /> Try again
            </button>
          </> : <button className="button primary" disabled={Object.keys(choices).length !== missed.length}>Check practice</button>}
        </div>
      </form>
    </div> : <div className="assignment-practice">
      <h3>Quiz review</h3>
      {assignment.questions.map((item, index) => {
        const correct = feedback.review[index].correct_choice;
        const selected = feedback.answers[index];
        return <section className="assignment-review" key={index}>
          <h4>{index + 1}. {item.question}</h4>
          <p>Your answer: {item.choices[selected]} {correct === selected ? "· Correct" : ""}</p>
          {correct !== selected && <p>Correct answer: {item.choices[correct]}</p>}
          <ReviewSources ids={feedback.review[index].source_ids} sources={feedback.sources} />
        </section>;
      })}
    </div>}
  </>;
}

function ReviewSources({ ids, sources }: { ids: number[]; sources: Source[] }) {
  return <div className="voice-sources">
    {sources.filter((source) => ids.includes(source.id)).map((source) => <details key={source.id}>
      <summary>{source.title} <span>{locationLabel(source)}</span></summary>
      <p>{source.text}</p>
    </details>)}
  </div>;
}

function AssignmentQuestion({ item, name, selected, correct, disabled, onSelect }: {
  item: Question; name: string; selected?: number; correct?: number; disabled: boolean; onSelect: (index: number) => void;
}) {
  return <fieldset className="assignment-question" disabled={disabled}>
    <legend>{item.question}</legend>
    <div className="quiz-choices">
      {item.choices.map((choice, index) => <label className="quiz-choice" key={index}
        data-result={correct === index ? "correct" : correct !== undefined && selected === index ? "incorrect" : undefined}>
        <input type="radio" name={name} checked={selected === index} onChange={() => onSelect(index)} />
        <span className="quiz-letter">{letters[index]}</span><span className="quiz-choice-text">{choice}</span>
        {correct === index && <span className="quiz-choice-feedback"><Check size={14} aria-hidden /> Correct</span>}
      </label>)}
    </div>
  </fieldset>;
}

function StudentAssignment({ assignment, startInPractice, onSubmitted }: {
  assignment: Assignment; startInPractice: boolean; onSubmitted: (feedback: Feedback) => void;
}) {
  const [answers, setAnswers] = useState<Record<number, number>>({});
  const [feedback, setFeedback] = useState(assignment.feedback);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const answered = Object.keys(answers).length;
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (answered !== assignment.questions.length || busy) return;
    setBusy(true);
    setError("");
    try {
      const result = await api<Feedback>("submit-quiz", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ quiz_id: assignment.id, answers: assignment.questions.map((_, index) => answers[index]) }),
      });
      setFeedback(result);
      onSubmitted(result);
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setBusy(false);
    }
  }
  if (feedback) return <AssignmentReview assignment={assignment} feedback={feedback} startInPractice={startInPractice} />;
  return <form onSubmit={submit}>
    <p className="assignment-instruction">Choose one answer for each question. You can review your answers after submitting.</p>
    {assignment.questions.map((item, index) => (
      <AssignmentQuestion key={index} item={item} name={`assignment-${index}`} selected={answers[index]} disabled={busy}
        onSelect={(choice) => setAnswers((current) => ({ ...current, [index]: choice }))} />
    ))}
    {error && <p className="message error" role="alert">{error}</p>}
    <div className="assignment-actions">
      <p role="status">{answered} of {assignment.questions.length} answered</p>
      <button className="button primary" disabled={busy || answered !== assignment.questions.length}>
        {busy ? "Submitting…" : "Submit quiz"}
      </button>
    </div>
  </form>;
}

function TeacherResults({ assignment }: { assignment: Assignment }) {
  const results = assignment.results ?? [];
  return <div className="teacher-results">
    <h3>Student results</h3>
    {results.length ? <table>
      <thead><tr><th scope="col">Student</th><th scope="col">Score</th></tr></thead>
      <tbody>{results.map((result, index) => <tr key={index}>
        <td>{result.name}</td><td>{result.score} / {assignment.questions.length}</td>
      </tr>)}</tbody>
    </table> : <p>No student has submitted this quiz yet.</p>}
    {!!results.length && <section className="missed-report">
      <h3>Questions students missed</h3>
      {assignment.missed_counts?.some(Boolean) ? <ul>
        {assignment.questions.map((item, index) => {
          const count = assignment.missed_counts?.[index] ?? 0;
          return count > 0 ? <li key={index}>{item.question} <strong>{count} missed</strong></li> : null;
        })}
      </ul> : <p>Every submitted answer was correct.</p>}
    </section>}
  </div>;
}

type StudentClassroomView = {
  visible: boolean; coachOpen: boolean; showClassroom: () => void; onCoachOpenChange: (open: boolean) => void;
  voice: CoachVoice;
};

export function ClassroomDashboard({ role, studentView }: { role: Account["role"]; studentView?: StudentClassroomView }) {
  const [dashboard, setDashboard] = useState<Dashboard | null>(null);
  const [selected, setSelected] = useState<MaterialSelection | null>(null);
  const [detail, setDetail] = useState<Assignment | PublishedMindMap | null>(null);
  const [error, setError] = useState("");
  const [refresh, setRefresh] = useState(0);
  const detailPanel = useRef<HTMLElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    void api<Dashboard>("classroom", { signal: controller.signal }).then(setDashboard).catch((failure) => {
      if (!controller.signal.aborted) setError((failure as Error).message);
    });
    return () => controller.abort();
  }, [refresh]);

  useEffect(() => {
    if (!selected) return;
    const controller = new AbortController();
    const resource = selected.kind === "quiz" ? "assignment" : "published-mind-map";
    void api<Assignment | PublishedMindMap>(`${resource}?id=${encodeURIComponent(selected.id)}`, { signal: controller.signal })
      .then((result) => {
        if (!controller.signal.aborted) setDetail(result);
      }).catch((failure) => {
        if (!controller.signal.aborted) setError((failure as Error).message);
      });
    return () => controller.abort();
  }, [selected]);

  useEffect(() => {
    if (selected && studentView?.visible) detailPanel.current?.focus();
  }, [selected, studentView?.visible]);

  function openMaterial(selection: MaterialSelection) {
    if (studentView) {
      studentView.onCoachOpenChange(false);
      studentView.showClassroom();
      window.scrollTo(0, 0);
    }
    setDetail(null);
    setError("");
    setSelected(selection);
  }

  function recordSubmission(id: string, feedback: Feedback) {
    setDashboard((current) => current && {
      ...current,
      assignments: current.assignments.map((item) => item.id === id
        ? { ...item, score: feedback.score, submitted_at: feedback.submitted_at } : item),
    });
    setRefresh((value) => value + 1);
    studentView?.onCoachOpenChange(true);
  }

  const classroomContent = <>
    {error && <p className="message error" role="alert">{error}</p>}
    {selected ? <section ref={detailPanel} tabIndex={-1} className="panel assignment-detail">
      <button type="button" className="text-button" onClick={() => { setSelected(null); setDetail(null); setError(""); }}>Back to classroom</button>
      {detail && "branches" in detail ? <>
        <h2>{detail.title}</h2>
        <p className="assignment-meta">{detail.subject} · {detail.grade} · Mind map</p>
        <MindMap key={detail.id} title={detail.title} branches={detail.branches} publishedId={detail.id} />
        <TextbookSources sources={detail.sources} />
      </> : detail ? <>
        <h2>{detail.title}</h2>
        <p className="assignment-meta">{detail.subject} · {detail.grade} · {detail.questions.length} questions</p>
        {role === "teacher" ? <TeacherResults assignment={detail} />
          : <StudentAssignment key={detail.id} assignment={detail} startInPractice={selected.kind === "quiz" && !!selected.practice}
            onSubmitted={(feedback) => recordSubmission(detail.id, feedback)} />}
      </> : !error && <p role="status"><LoaderCircle size={17} className="spin" aria-hidden /> Loading {selected.kind === "quiz" ? "quiz" : "mind map"}…</p>}
    </section> : !dashboard ? !error && <p role="status">Loading classroom…</p>
      : <div className="classroom-list">
        {role === "student" && <StudentProgress assignments={dashboard.assignments} />}
        {!dashboard.classes.length && <p className="message">Your account has no classroom yet.</p>}
        {dashboard.classes.map((room) => {
          const assignments = dashboard.assignments.filter((item) => item.classroom_id === room.id);
          const mindMaps = dashboard.mind_maps.filter((item) => item.classroom_id === room.id);
          return <section className="panel classroom-panel" key={room.id}>
            <div className="panel-heading"><span className="heading-icon"><GraduationCap size={21} aria-hidden /></span>
              <div><h2>{room.name}</h2><p>{assignments.length} {assignments.length === 1 ? "quiz" : "quizzes"} · {mindMaps.length} {mindMaps.length === 1 ? "mind map" : "mind maps"}</p></div></div>
            {!assignments.length && !mindMaps.length && <p className="classroom-empty">{role === "teacher" ? "Generate a quiz or mind map in Content studio and publish it to this class." : "Your teacher has not published anything yet."}</p>}
            {assignments.map((item) => <article className="classroom-row" key={item.id}>
              <span className="heading-icon muted"><ClipboardList size={19} aria-hidden /></span>
              <div><h3>{item.title}</h3><p>{item.subject} · {item.question_count} questions</p></div>
              <div className="classroom-row-action">
                <span>{role === "teacher" ? `${item.submissions} submitted` : item.submitted_at ? `${item.score} / ${item.question_count}` : "To do"}</span>
                <button type="button" className="button secondary" onClick={() => openMaterial({ id: item.id, kind: "quiz" })}>
                  {role === "teacher" ? "Results" : item.submitted_at ? "Review quiz" : "Start quiz"}
                </button>
              </div>
            </article>)}
            {mindMaps.map((item) => <article className="classroom-row" key={item.id}>
              <span className="heading-icon muted"><Network size={19} aria-hidden /></span>
              <div><h3>{item.title}</h3><p>{item.subject} · Mind map</p></div>
              <div className="classroom-row-action">
                <button type="button" className="button secondary" onClick={() => openMaterial({ id: item.id, kind: "mind-map" })}>
                  Open mind map
                </button>
              </div>
            </article>)}
          </section>;
        })}
      </div>}
  </>;

  return <>
    <div hidden={studentView?.visible === false}>{classroomContent}</div>
    {studentView && dashboard && <StudentCoach dashboard={dashboard} open={studentView.coachOpen}
      onOpenChange={studentView.onCoachOpenChange} onOpen={openMaterial} voice={studentView.voice} />}
  </>;
}

export function StudentClassroom({ account, onSignOut }: { account: Account; onSignOut: () => void }) {
  const [view, setView] = useState<"classroom" | "tutor">("classroom");
  const [coachOpen, setCoachOpen] = useState(true);
  const [simulation, setSimulation] = useState<{ lesson: SimulationLesson; narration?: SimulationNarration } | null>(null);
  const pageTitle = useRef<HTMLHeadingElement>(null);

  function openSimulation(lesson: SimulationLesson, narration?: SimulationNarration) {
    setSimulation({ lesson, narration });
    setCoachOpen(false);
  }

  function closeSimulation() {
    setSimulation(null);
    simulation?.narration?.finish();
    window.requestAnimationFrame(() => pageTitle.current?.focus());
  }

  function showView(next: "classroom" | "tutor") {
    if (simulation) closeSimulation();
    setView(next);
    if (next === "tutor") setCoachOpen(false);
  }

  const voice = useCoachVoice(setCoachOpen, openSimulation);
  return <div className="student-shell">
    <header className="student-topbar">
      <div className="brand"><span className="brand-icon"><GraduationCap size={23} /></span>Lesson Studio</div>
      <button type="button" className="button secondary" onClick={() => { voice.disable(); onSignOut(); }}>
        <LogOut size={17} aria-hidden /> Sign out
      </button>
    </header>
    <main className="student-main">
      <nav className="student-navigation" aria-label="Student workspace">
        <button type="button" className="button secondary" aria-current={!simulation && view === "classroom" ? "page" : undefined}
          onClick={() => showView("classroom")}><ClipboardList size={17} aria-hidden /> My classroom</button>
        <button type="button" className="button secondary" aria-current={!simulation && view === "tutor" ? "page" : undefined}
          onClick={() => showView("tutor")}><Headphones size={17} aria-hidden /> AI Personal Tutor</button>
      </nav>
      <header className="page-intro">
        <h1 ref={pageTitle} tabIndex={-1}>{simulation ? "Simulation world" : view === "tutor" ? "AI Personal Tutor" : `${account.name}'s classroom`}</h1>
        {!simulation && <p>{view === "tutor" ? "Get an explanation, a hint, or feedback on your work using your classroom textbook."
          : "Take assigned quizzes, review your scores, and explore shared mind maps."}</p>}
      </header>
      {view === "tutor" && <div hidden={Boolean(simulation)}>
        <StudentTutor onUseAudio={voice.disable} onOpenSimulation={openSimulation} />
      </div>}
      {simulation && <SimulationWorld lesson={simulation.lesson} narration={simulation.narration} onClose={closeSimulation} />}
      <ClassroomDashboard role="student" studentView={{ visible: !simulation && view === "classroom", coachOpen,
        showClassroom: () => showView("classroom"), onCoachOpenChange: setCoachOpen, voice }} />
    </main>
  </div>;
}
