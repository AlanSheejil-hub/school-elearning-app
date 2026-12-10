"use client";

import {
  Atom, BookOpen, BookOpenText, BookPlus, Calculator, Check, ChevronDown, ClipboardList,
  Copy, FileCheck2, FileQuestion, FileScan, FileText, Globe2, GraduationCap, Headphones, Layers, LibraryBig, LoaderCircle,
  KeyRound, Languages, LogOut, Monitor, Network, Printer, RotateCcw, SlidersHorizontal, Sparkles, Table2, UploadCloud, UsersRound, X,
} from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { SelectField } from "./select-field";
import { api, locationLabel, type Source } from "./api-client";
import { VoiceTutor } from "./voice-tutor";
import { ClassroomDashboard, PublishMaterial, StudentClassroom, type PublishableQuestion } from "./classroom";
import { SignIn, type Account } from "./sign-in";
import type { TutorCatalog } from "./student-tutor";
import { CitationLinks, TextbookSources } from "./citation-links";
import { QuestionPaper, type Paper } from "./teacher-materials";
import { MindMap, type MindMapBranch } from "./mind-map";
import { ConceptMap, type ConceptChart } from "./concept-map";
import { BookReader } from "./book-reader";

type Subject = { id: string; name: string };
type Book = {
  id: string; subject: string; title: string; filename: string; chunk_count: number; grades: string[]; has_original: boolean;
};
type IndexJob = {
  id: string; title: string; subject: string; status: "queued" | "reading" | "indexing" | "ready" | "failed";
  grade: string | null; pages_read: number; page_count: number; book_id: string | null; error: string | null;
};
type Catalog = {
  subjects: Subject[]; books: Book[]; index_jobs: IndexJob[];
  ai_configured: boolean; ai_configuration_error: string | null; tutor_sharing: TutorCatalog;
};
type QuizQuestion = PublishableQuestion;
type ComparisonChart = {
  left_heading: string;
  right_heading: string;
  rows: { criterion: string; left: string; right: string; source_ids: number[] }[];
};
type TranslatedNotes = { title: string; sections: { number: number; heading: string; text: string }[] };
type Draft = {
  title: string;
  sections: { heading: string; text: string; source_ids: number[] }[];
  sources: Source[];
  quiz_questions?: QuizQuestion[] | null;
  comparison?: ComparisonChart | null;
  question_paper?: Paper | null;
  mind_map?: MindMapBranch[] | null;
  concept_map?: ConceptChart | null;
};
type PreviewDraft = Draft & {
  subject: string; subjectName?: string; bookId: string; grade: string; difficultyLabel?: string;
  format: MaterialFormat; requestId: string; tamil?: TranslatedNotes; showTamil?: boolean;
};
const choiceLetters = ["A", "B", "C", "D"];

const formats = [
  { id: "notes", label: "Study notes", icon: BookOpenText },
  { id: "worksheet", label: "Worksheet", icon: FileText },
  { id: "quiz", label: "Quiz", icon: FileQuestion },
  { id: "flashcards", label: "Flashcards", icon: Layers },
  { id: "lesson_plan", label: "Lesson plan", icon: ClipboardList },
  { id: "comparison", label: "Comparison chart", icon: Table2 },
  { id: "question_paper", label: "Question paper", icon: FileCheck2 },
  { id: "mind_map", label: "Mind map", icon: Network },
  { id: "concept_map", label: "Concept map", icon: Layers },
] as const;
type MaterialFormat = (typeof formats)[number]["id"];
const subjectIcons = { science: Atom, mathematics: Calculator, english: BookOpen,
  "social-studies": Globe2, "computer-science": Monitor };
const grades = ["General", ...Array.from({ length: 12 }, (_, index) => `Grade ${index + 1}`)];
const gradeOptions = grades.map((value) => ({ value, label: value }));
const difficultyOptions = [
  { value: "easy", label: "Easy", detail: "Recall and basic understanding" },
  { value: "medium", label: "Medium", detail: "Understanding and simple application" },
  { value: "hard", label: "Hard", detail: "Multi-step reasoning and analysis" },
];
const allBooks = "all-books";
const busyIndexJob = (job: IndexJob) => job.status === "queued" || job.status === "reading" || job.status === "indexing";

function ScanIndexStatus({ jobs, disabled, onUse }: { jobs: IndexJob[]; disabled: boolean; onUse: (job: IndexJob) => void }) {
  const visible = [...jobs.filter(busyIndexJob), ...jobs.filter((job) => !busyIndexJob(job)).slice(0, 3)];
  if (!visible.length) return null;
  return <section className="panel scan-index" aria-label="Scan indexing">
    {visible.map((job) => {
      const statusText = {
        queued: "Queued for OCR",
        reading: `Reading pages · ${job.pages_read} of ${job.page_count}`,
        indexing: "Storing searchable passages",
        ready: "Indexed and ready to use",
        failed: job.error ?? "Indexing could not be completed.",
      }[job.status];
      return <div className="scan-row" key={job.id}>
        <span className="heading-icon"><FileScan size={18} aria-hidden /></span>
        <div className="scan-row-copy"><strong>{job.title}</strong>
          <p className={job.status === "failed" ? "scan-error" : undefined}>{statusText}</p>
          {job.status === "reading" && <progress aria-label={`Pages read for ${job.title}`}
            value={job.pages_read} max={job.page_count} />}
        </div>
        {job.status === "ready" && job.book_id && <button type="button" className="button secondary" disabled={disabled} onClick={() => onUse(job)}>Use book</button>}
      </div>;
    })}
  </section>;
}

function QuizPreview({ title, questions, subjectName, grade, difficulty }: {
  title: string; questions: QuizQuestion[]; subjectName?: string; grade: string; difficulty?: string;
}) {
  const [answers, setAnswers] = useState<Record<number, number>>({});
  const [submitted, setSubmitted] = useState(false);
  const answered = Object.keys(answers).length;
  const score = questions.filter((item, index) => answers[index] === item.correct_choice).length;

  return (
    <>
      <header className="quiz-header">
        <span className="quiz-header-icon"><ClipboardList size={22} aria-hidden /></span>
        <h2>{title}</h2>
        <ul aria-label="Quiz details">
          {subjectName && <li>{subjectName}</li>}
          {grade !== "General" && <li>{grade}</li>}
          {difficulty && <li>{difficulty}</li>}
          <li>{questions.length} {questions.length === 1 ? "question" : "questions"}</li>
        </ul>
      </header>
      <p className="quiz-instructions">Choose one answer for each question.</p>
      <form onSubmit={(event) => {
        event.preventDefault();
        if (answered === questions.length) setSubmitted(true);
      }}>
      <ol className="quiz-questions" role="list">
        {questions.map((item, questionIndex) => (
          <li className="quiz-question" key={questionIndex}>
            <div className="quiz-question-heading">
              <span className="quiz-number">{String(questionIndex + 1).padStart(2, "0")}</span>
              <h3 id={`question-${questionIndex}`}>{item.question}</h3>
            </div>
            <div className="quiz-choices" role="radiogroup" aria-labelledby={`question-${questionIndex}`}>
              {item.choices.map((choice, index) => (
                <label key={index} className="quiz-choice"
                  data-result={submitted && index === item.correct_choice ? "correct"
                    : submitted && answers[questionIndex] === index ? "incorrect" : undefined}>
                  <input type="radio" name={`answer-${questionIndex}`} value={index}
                    checked={answers[questionIndex] === index} disabled={submitted}
                    onChange={() => setAnswers((current) => ({ ...current, [questionIndex]: index }))} />
                  <span className="quiz-letter">{choiceLetters[index]}</span>
                  <span className="quiz-choice-text">{choice}</span>
                  {submitted && index === item.correct_choice && <span className="quiz-choice-feedback"><Check size={15} aria-hidden /> Correct</span>}
                  {submitted && index !== item.correct_choice && answers[questionIndex] === index && <span className="quiz-choice-feedback"><X size={15} aria-hidden /> Your answer</span>}
                </label>
              ))}
            </div>
            <CitationLinks ids={item.source_ids} />
          </li>
        ))}
      </ol>
      <div className="quiz-practice-actions">
        <p role="status">{submitted ? `Score: ${score} of ${questions.length} correct` : `${answered} of ${questions.length} answered`}</p>
        {submitted ? <button type="button" className="button secondary" onClick={() => {
          setAnswers({});
          setSubmitted(false);
        }}><RotateCcw size={16} /> Try again</button>
          : <button type="submit" className="button primary" disabled={answered !== questions.length}>Check answers</button>}
      </div>
      </form>
      <details className="quiz-key">
        <summary>
          <span className="quiz-key-icon"><KeyRound size={18} aria-hidden /></span>
          <span>Teacher answer key</span>
          <ChevronDown className="quiz-key-chevron" size={17} aria-hidden />
        </summary>
        <ol className="quiz-answers" role="list">
          {questions.map((item, index) => (
            <li key={index}>
              <span className="quiz-answer-number">{index + 1}.</span>
              <span className="quiz-letter">{choiceLetters[item.correct_choice]}</span>
              <span>{item.choices[item.correct_choice]}</span>
            </li>
          ))}
        </ol>
      </details>
    </>
  );
}

function ComparisonPreview({ title, chart }: { title: string; chart: ComparisonChart }) {
  return (
    <section className="comparison-preview">
      <h2 id="comparison-title">{title}</h2>
      <div className="comparison-scroll" role="region" tabIndex={0} aria-labelledby="comparison-title">
        <table>
          <thead><tr><th scope="col">Point of comparison</th><th scope="col">{chart.left_heading}</th><th scope="col">{chart.right_heading}</th></tr></thead>
          <tbody>
            {chart.rows.map((row, index) => <tr key={index}>
              <th scope="row">{row.criterion}<CitationLinks ids={row.source_ids} /></th>
              <td>{row.left}</td><td>{row.right}</td>
            </tr>)}
          </tbody>
        </table>
      </div>
    </section>
  );
}

type Session = { account: Account | null; demo_enabled: boolean };

export default function Home() {
  const [session, setSession] = useState<Session | null>(null);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    void api<Session>("session", { signal: controller.signal }).then(setSession).catch((failure) => {
      if (!controller.signal.aborted) setError((failure as Error).message);
    });
    return () => controller.abort();
  }, [retry]);

  async function signOut() {
    try {
      await api("sign-out", { method: "POST" });
      setError("");
      setSession((current) => current && { ...current, account: null });
    } catch (failure) {
      setError((failure as Error).message);
    }
  }

  if (!session) return <main className="session-status">
    {error ? <><p role="alert">{error}</p><button type="button" className="button secondary" onClick={() => {
      setError(""); setRetry((current) => current + 1);
    }}>Retry</button></> : <p role="status">Loading Lesson Studio…</p>}
  </main>;
  if (!session.account) return <SignIn demo={session.demo_enabled} onSignIn={(account) => setSession({ ...session, account })} />;
  return <>
    {error && <p className="message error session-error" role="alert">{error}</p>}
    {session.account.role === "teacher"
      ? <TeacherStudio account={session.account} onSignOut={() => void signOut()} />
      : <StudentClassroom account={session.account} onSignOut={() => void signOut()} />}
  </>;
}

function TeacherStudio({ account, onSignOut }: { account: Account; onSignOut: () => void }) {
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [libraryError, setLibraryError] = useState("");
  const [subject, setSubject] = useState("science");
  const [studioBookId, setStudioBookId] = useState("");
  const [tutorBookId, setTutorBookId] = useState("");
  const [topic, setTopic] = useState("");
  const [grade, setGrade] = useState("Grade 7");
  const [difficulty, setDifficulty] = useState("medium");
  const [format, setFormat] = useState<MaterialFormat>("notes");
  const [view, setView] = useState<"studio" | "library" | "tutor" | "classroom">("studio");
  const [draft, setDraft] = useState<PreviewDraft | null>(null);
  const [generating, setGenerating] = useState(false);
  const [generationError, setGenerationError] = useState("");
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState("");
  const [uploadSubject, setUploadSubject] = useState(subject);
  const [uploadGrade, setUploadGrade] = useState(grade);
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [assigningBook, setAssigningBook] = useState<Book | null>(null);
  const [readingBook, setReadingBook] = useState<Book | null>(null);
  const [sharingBook, setSharingBook] = useState<Book | null>(null);
  const [sharingBusy, setSharingBusy] = useState(false);
  const [sharingError, setSharingError] = useState("");
  const [notice, setNotice] = useState("");
  const [copyStatus, setCopyStatus] = useState("");
  const [translating, setTranslating] = useState<PreviewDraft | null>(null);
  const [translationError, setTranslationError] = useState<{ draft: PreviewDraft; message: string } | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const sharingDialog = useRef<HTMLDialogElement>(null);
  const uploadForm = useRef<HTMLFormElement>(null);
  const preview = useRef<HTMLElement>(null);
  const catalogRequest = useRef(0);

  const subjects = catalog?.subjects ?? [];
  const books = catalog?.books ?? [];
  const indexJobs = catalog?.index_jobs ?? [];
  const hasActiveJobs = indexJobs.some(busyIndexJob);
  const subjectBooks = books.filter((book) => book.subject === subject);
  const studioGradeOptions = gradeOptions.filter(({ value }) => subjectBooks.some((book) => book.grades.includes(value)));
  const studioGrade = studioGradeOptions.find(({ value }) => value === grade)?.value ?? studioGradeOptions[0]?.value;
  const matchingBooks = studioGrade ? subjectBooks.filter((book) => book.grades.includes(studioGrade)) : [];
  const studioBook = matchingBooks.find((book) => book.id === studioBookId) ?? matchingBooks[0];
  const selectedSubject = subjects.find((item) => item.id === subject);
  const subjectOptions = subjects.map((item) => {
    const count = books.filter((book) => book.subject === item.id).length;
    return { value: item.id, label: item.name, detail: `${count} indexed ${count === 1 ? "book" : "books"}` };
  });
  const bookOptions = [
    { value: allBooks, label: "All books in this subject" },
    ...subjectBooks.map((book) => ({ value: book.id, label: book.title })),
  ];
  const settingsDisabled = !catalog || generating || uploading;
  const isAssessment = format === "quiz" || format === "question_paper";
  const visibleTranslation = draft?.showTamil ? draft.tamil : undefined;
  const visibleSections = draft?.sections.map((section, index) => {
    const translation = visibleTranslation?.sections[index];
    return translation ? { ...section, heading: translation.heading, text: translation.text } : section;
  }) ?? [];
  const visibleTitle = visibleTranslation?.title ?? draft?.title;
  const viewTitle = { studio: "Content studio", tutor: "Voice tutor", library: "Book library", classroom: "Classroom" }[view];

  async function loadLibrary(signal?: AbortSignal) {
    const requestId = ++catalogRequest.current;
    setLibraryError("");
    try {
      const data = await api<Catalog>("library", { signal, cache: "no-store" });
      if (!signal?.aborted && requestId === catalogRequest.current) setCatalog(data);
    } catch (error) {
      if (!signal?.aborted && requestId === catalogRequest.current) setLibraryError((error as Error).message);
    }
  }

  useEffect(() => {
    const controller = new AbortController();
    void loadLibrary(controller.signal);
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (!hasActiveJobs) return;
    const controller = new AbortController();
    let timer: number;
    async function poll() {
      await loadLibrary(controller.signal);
      if (!controller.signal.aborted) timer = window.setTimeout(poll, 2000);
    }
    timer = window.setTimeout(poll, 2000);
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [hasActiveJobs]);

  function chooseSubject(id: string) {
    setSubject(id);
    setTutorBookId("");
    chooseStudioBook("");
  }

  function chooseGrade(value: string) {
    setGrade(value);
    chooseStudioBook("");
  }

  function chooseStudioBook(id: string) {
    setStudioBookId(id);
    setDraft(null);
    setGenerationError("");
    setCopyStatus("");
  }

  function openBookDialog(book: Book | null = null) {
    setAssigningBook(book);
    setUploadSubject(book?.subject ?? subject);
    setUploadGrade(view === "studio" ? studioGrade ?? grade : grade);
    setUploadError("");
    setUploadFile(null);
    uploadForm.current?.reset();
    dialog.current?.showModal();
  }

  function useIndexedBook(book: Book, preferredGrade = grade) {
    const bookGrade = book.grades.includes(preferredGrade)
      ? preferredGrade : grades.find((level) => book.grades.includes(level));
    if (!bookGrade) {
      openBookDialog(book);
      return;
    }
    chooseSubject(book.subject);
    setGrade(bookGrade);
    setStudioBookId(book.id);
    setView("studio");
  }

  function openSharing(book: Book) {
    setSharingBook(book);
    setSharingError("");
    sharingDialog.current?.showModal();
  }

  async function changeSharing(classroomId: string, shared: boolean) {
    if (!sharingBook || sharingBusy) return;
    const book = sharingBook;
    setSharingBusy(true);
    setSharingError("");
    try {
      await api("tutor-sharing", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ classroom_id: classroomId, book_id: book.id, shared }),
      });
      catalogRequest.current++;
      setCatalog((current) => {
        if (!current) return current;
        const shares = current.tutor_sharing.books.filter((item) => item.classroom_id !== classroomId || item.id !== book.id);
        if (shared) shares.push({ classroom_id: classroomId, id: book.id, title: book.title, subject: book.subject });
        return { ...current, tutor_sharing: { ...current.tutor_sharing, books: shares } };
      });
    } catch (failure) {
      setSharingError((failure as Error).message);
    } finally {
      setSharingBusy(false);
    }
  }

  async function saveTextbook(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (uploading || (!assigningBook && (!uploadFile || !catalog?.ai_configured))) return;
    if (uploadFile && uploadFile.size > 20 * 1024 * 1024) {
      setUploadError("Choose a file up to 20 MB.");
      return;
    }
    const body = new FormData(event.currentTarget);
    body.set("subject", uploadSubject);
    body.set("grade", uploadGrade);
    setUploading(true);
    setNotice("");
    setUploadError("");
    try {
      const result = assigningBook
        ? { book: await api<Book>("book-grade", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ book_id: assigningBook.id, grade: uploadGrade }),
        }) }
        : await api<{ book: Book } | { job: IndexJob }>("books", { method: "POST", body });
      catalogRequest.current++;
      if ("job" in result) {
        setCatalog((current) => current && {
          ...current, index_jobs: [result.job, ...current.index_jobs.filter((job) => job.id !== result.job.id)],
        });
        chooseSubject(result.job.subject);
        setGrade(result.job.grade ?? uploadGrade);
        setView("library");
        dialog.current?.close();
        void loadLibrary();
        return;
      }
      setCatalog((current) => current && {
        ...current, books: current.books.some((book) => book.id === result.book.id)
          ? current.books.map((book) => book.id === result.book.id ? result.book : book)
          : [result.book, ...current.books],
      });
      chooseSubject(result.book.subject);
      setGrade(uploadGrade);
      setStudioBookId(result.book.id);
      setTutorBookId(result.book.id);
      if (assigningBook) setView("studio");
      setNotice(`${result.book.title} is ready to use for ${uploadGrade}.`);
      dialog.current?.close();
    } catch (error) {
      setUploadError((error as Error).message);
    } finally {
      setUploading(false);
    }
  }

  async function generate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (generating || uploading || !studioGrade || !studioBook || !catalog?.ai_configured || topic.trim().length < 3) return;
    setGenerating(true);
    setGenerationError("");
    setCopyStatus("");
    setTranslationError(null);
    setDraft(null);
    try {
      const result = await api<Draft>("generate", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ subject, book_id: studioBook.id, topic, grade: studioGrade, format, match_book_grade: true,
          ...(isAssessment ? { difficulty } : {}),
        }),
      });
      setDraft({
        ...result, subject, subjectName: selectedSubject?.name, bookId: studioBook.id, grade: studioGrade, format,
        requestId: crypto.randomUUID(),
        difficultyLabel: isAssessment ? difficultyOptions.find((option) => option.value === difficulty)?.label : undefined,
      });
      if (window.matchMedia("(max-width: 1000px)").matches) {
        preview.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    } catch (error) {
      setGenerationError((error as Error).message);
    } finally {
      setGenerating(false);
    }
  }

  async function toggleTamil() {
    if (!draft || draft.format !== "notes" || translating === draft) return;
    setCopyStatus("");
    setTranslationError(null);
    if (draft.tamil) {
      setDraft({ ...draft, showTamil: !draft.showTamil });
      return;
    }
    setTranslating(draft);
    try {
      const tamil = await api<TranslatedNotes>("translate", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: draft.title, sections: draft.sections.map(({ heading, text }) => ({ heading, text })),
        }),
      });
      setDraft((current) => current === draft ? { ...current, tamil, showTamil: true } : current);
    } catch (error) {
      setTranslationError({ draft, message: (error as Error).message });
    } finally {
      setTranslating((current) => current === draft ? null : current);
    }
  }

  async function copyDraft() {
    if (!draft) return;
    const sections = visibleSections.map((section) => {
      const refs = [...new Set(section.source_ids)].map((id) => `[${id}]`).join(" ");
      return `${section.heading}\n${section.text}\n${refs}`;
    });
    const sources = draft.sources.map((source) => `[${source.id}] ${source.title}, ${locationLabel(source)}`);
    try {
      await navigator.clipboard.writeText([visibleTitle, ...sections, `Sources\n${sources.join("\n")}`].join("\n\n"));
      setCopyStatus("Copied");
    } catch {
      setCopyStatus("Clipboard unavailable");
    }
  }

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <span className="brand-icon"><GraduationCap size={25} /></span>
          <span>Lesson Studio</span>
        </div>
        <nav aria-label="Workspace" className="navigation">
          <button type="button" aria-current={view === "studio" ? "page" : undefined}
            onClick={() => setView("studio")}><Sparkles size={18} /> Content studio</button>
          <button type="button" aria-current={view === "classroom" ? "page" : undefined}
            onClick={() => setView("classroom")}><UsersRound size={18} /> Classroom</button>
          <button type="button" aria-current={view === "tutor" ? "page" : undefined}
            onClick={() => setView("tutor")}><Headphones size={18} /> Voice tutor</button>
          <button type="button" aria-current={view === "library" ? "page" : undefined}
            onClick={() => setView("library")}><LibraryBig size={18} /> Book library <span className="nav-count">{books.length}</span></button>
        </nav>
        <div className="subject-nav">
          <h2>Subjects</h2>
          {subjects.map((item) => {
            const Icon = subjectIcons[item.id as keyof typeof subjectIcons] ?? BookOpen;
            const count = books.filter((book) => book.subject === item.id).length;
            return <button key={item.id} type="button" aria-pressed={subject === item.id}
              disabled={generating || uploading} onClick={() => chooseSubject(item.id)}>
              <Icon size={17} /> {item.name} <span className="nav-count">{count}</span>
            </button>;
          })}
        </div>
      </aside>

      <main className="main">
        <header className="topbar">
          <span className="breadcrumb">{viewTitle}</span>
          <div className="teacher-top-actions">
            {(view === "library" || view === "tutor") && <button type="button" className="button secondary" onClick={() => openBookDialog()} disabled={settingsDisabled}>
              <BookPlus size={18} /> Upload book
            </button>}
            <span className="teacher-account">{account.name}</span>
            <button type="button" className="button secondary" onClick={onSignOut}><LogOut size={17} aria-hidden /> Sign out</button>
          </div>
        </header>

        <div className="workspace">
          <header className="page-intro">
            <h1>{view === "studio" ? "Create learning materials" : viewTitle}</h1>
            <p>{view === "studio"
              ? "Turn your textbooks into classroom resources with references to the original passages."
              : view === "classroom" ? "Open shared mind maps and review quiz submissions."
              : view === "tutor" ? "Speak or type a question and get a short answer grounded in your textbook."
              : "Organize textbooks by grade and subject for use in classroom materials."}</p>
          </header>
          {libraryError && <div className="message error" role="alert">{libraryError}
            <button type="button" className="text-button" onClick={() => void loadLibrary()}>Retry</button>
          </div>}
          {catalog && !catalog.ai_configured && <div className="message" role="status">
            {catalog.ai_configuration_error}
            <button type="button" className="text-button" onClick={() => void loadLibrary()}>Retry</button>
          </div>}
          {notice && <p className="message success" role="status"><Check size={18} /> {notice}</p>}
          {view === "library" && <ScanIndexStatus jobs={indexJobs} disabled={settingsDisabled} onUse={(job) => {
            const book = books.find((item) => item.id === job.book_id);
            if (book) useIndexedBook(book, job.grade ?? grade);
          }} />}

          {view === "classroom" ? <ClassroomDashboard role="teacher" /> : view === "studio" ? (
            <div className={draft?.quiz_questions?.length || draft?.question_paper || draft?.mind_map || draft?.concept_map
              ? "studio-grid quiz-layout" : "studio-grid"}>
              <section className="panel controls">
                <div className="panel-heading">
                  <span className="heading-icon"><Sparkles size={19} /></span>
                  <div><h2>Material settings</h2><p>Choose what to create and which books to use.</p></div>
                </div>
                <form onSubmit={generate} className="generator">
                  <fieldset disabled={settingsDisabled}>
                    <legend className="sr-only">Material settings</legend>
                    <div className="field"><label htmlFor="source-subject">Subject</label>
                      <SelectField id="source-subject" value={selectedSubject ? subject : ""} onChange={chooseSubject}
                        options={subjectOptions} placeholder="Select a subject" icon={Layers} disabled={settingsDisabled} />
                    </div>
                    {studioGrade && <div className="field"><label htmlFor="grade">Grade level</label>
                      <SelectField id="grade" value={studioGrade} onChange={chooseGrade} options={studioGradeOptions}
                        icon={GraduationCap} disabled={settingsDisabled} />
                    </div>}
                    {studioBook && <div className="field"><label htmlFor="source-book">Auto</label>
                      <SelectField id="source-book" value={studioBook.id} icon={BookOpen} disabled={settingsDisabled}
                        options={matchingBooks.map((book) => ({ value: book.id, label: book.title }))}
                        onChange={chooseStudioBook} />
                    </div>}
                    <div className="field">
                      <button type="button" className="button secondary" onClick={() => openBookDialog()}>
                        <BookPlus size={17} aria-hidden /> Manual upload
                      </button>
                    </div>
                    <div className="field"><label htmlFor="topic">Topic</label>
                      <input id="topic" value={topic} onChange={(event) => setTopic(event.target.value)}
                        required minLength={3} maxLength={180} placeholder={format === "comparison"
                          ? "e.g. Photosynthesis vs. respiration" : "e.g. How photosynthesis works"} />
                    </div>
                    <fieldset className="format-field">
                      <legend>Material type</legend>
                      <div className="format-grid">
                        {formats.map(({ id, label, icon: Icon }) => <label className="format" key={id}>
                          <input type="radio" name="format" value={id} checked={format === id} onChange={() => setFormat(id)} />
                          <span><Icon size={17} />{label}</span>
                        </label>)}
                      </div>
                    </fieldset>
                    {isAssessment && <div className="field"><label htmlFor="difficulty">Difficulty</label>
                      <SelectField id="difficulty" value={difficulty} onChange={setDifficulty} options={difficultyOptions}
                        icon={SlidersHorizontal} disabled={settingsDisabled} />
                    </div>}
                  </fieldset>
                  {generationError && <p className="message error" role="alert">{generationError}</p>}
                  <button className="button primary generate" disabled={!catalog?.ai_configured || !studioBook || generating || uploading || topic.trim().length < 3}>
                    {generating ? <LoaderCircle size={19} className="spin" /> : <Sparkles size={19} />}
                    {generating ? "Generating materials…" : "Generate material"}
                  </button>
                </form>
              </section>

              <section ref={preview} className="panel preview" aria-labelledby="preview-title" aria-busy={generating}>
                <div className="panel-heading">
                  <span className="heading-icon muted"><FileText size={19} /></span>
                  <div><h2 id="preview-title">Preview</h2><p>Review the draft and its textbook references.</p></div>
                  {draft && <div className="preview-actions">
                    <button type="button" className="icon-button" title="Copy material" aria-label="Copy material" onClick={() => void copyDraft()}><Copy size={17} /></button>
                    <button type="button" className="icon-button" title="Print material" aria-label="Print material" onClick={() => window.print()}><Printer size={17} /></button>
                  </div>}
                </div>
                {draft ? (
                  <article className={draft.question_paper ? "draft paper-draft" : "draft"}>
                    {copyStatus && <p className="copy-status" role="status">{copyStatus}</p>}
                    {draft.format === "notes" && <div className="translation-tools">
                      <button type="button" className="button secondary" onClick={() => void toggleTamil()}
                        disabled={translating === draft}>
                        {translating === draft ? <LoaderCircle size={17} className="spin" /> : <Languages size={17} />}
                        {translating === draft ? "Translating…" : draft.showTamil ? "Show original" : draft.tamil ? "Show Tamil" : "Translate to Tamil"}
                      </button>
                      <span className="translation-status" role="status">
                        {visibleTranslation && <span lang="ta">தமிழ் மொழிபெயர்ப்பு</span>}
                      </span>
                    </div>}
                    {translationError?.draft === draft && <p className="message error" role="alert">{translationError.message}</p>}
                    {draft.quiz_questions?.length ? (
                      <>
                        <PublishMaterial key={draft.requestId} title={draft.title} subject={draft.subjectName ?? "General"} grade={draft.grade}
                          material={{ kind: "quiz", questions: draft.quiz_questions }} sources={draft.sources} requestId={draft.requestId}
                          onPublished={() => setView("classroom")} />
                        <QuizPreview title={draft.title} questions={draft.quiz_questions} subjectName={draft.subjectName}
                          grade={draft.grade} difficulty={draft.difficultyLabel} />
                      </>
                    ) : draft.comparison ? (
                      <ComparisonPreview title={draft.title} chart={draft.comparison} />
                    ) : draft.question_paper ? (
                      <QuestionPaper title={draft.title} paper={draft.question_paper} subject={draft.subjectName}
                        grade={draft.grade} difficulty={draft.difficultyLabel} />
                    ) : draft.mind_map ? (
                      <>
                        <PublishMaterial key={draft.requestId} title={draft.title} subject={draft.subjectName ?? "General"} grade={draft.grade}
                          material={{ kind: "mind-map", branches: draft.mind_map }} sources={draft.sources} requestId={draft.requestId}
                          onPublished={() => setView("classroom")} />
                        <MindMap title={draft.title} branches={draft.mind_map}
                          subject={draft.subject} bookId={draft.bookId} grade={draft.grade} />
                      </>
                    ) : draft.concept_map ? (
                      <ConceptMap title={draft.title} chart={draft.concept_map} />
                    ) : (
                      <>
                        <h2 lang={visibleTranslation ? "ta" : undefined}>{visibleTitle}</h2>
                        {visibleSections.map((section, index) => <section key={index} className="draft-section">
                          <h3 lang={visibleTranslation ? "ta" : undefined}>{section.heading}</h3>
                          <p lang={visibleTranslation ? "ta" : undefined}>{section.text}</p>
                          <CitationLinks ids={section.source_ids} />
                        </section>)}
                      </>
                    )}
                    <TextbookSources sources={draft.sources} />
                  </article>
                ) : (
                  <div className="empty-preview" role="status">
                    <div className="empty-icon">{generating ? <LoaderCircle className="spin" size={30} /> : <BookOpenText size={32} />}</div>
                    <h3>{generating ? "Drafting your material" : "No material generated yet"}</h3>
                    <p>{generating ? "The studio is finding relevant passages and writing a draft."
                      : "Select a subject, enter a topic, and generate a draft. Its citations will appear here."}</p>
                  </div>
                )}
              </section>
            </div>
          ) : view === "tutor" ? (
            <div className="voice-grid">
              <section className="panel">
                <div className="panel-heading">
                  <span className="heading-icon"><BookOpen size={19} aria-hidden /></span>
                  <div><h2>Textbook context</h2><p>Changing these settings starts a new conversation.</p></div>
                </div>
                <div className="voice-settings">
                  <div className="field"><label htmlFor="voice-subject">Subject</label>
                    <SelectField id="voice-subject" value={selectedSubject ? subject : ""} onChange={chooseSubject}
                      options={subjectOptions} placeholder="Select a subject" icon={Layers} disabled={settingsDisabled} />
                  </div>
                  <div className="field"><label htmlFor="voice-book">Source book</label>
                      <SelectField id="voice-book" value={subjectBooks.length ? tutorBookId || allBooks : ""} icon={BookOpen}
                      options={bookOptions} placeholder="No indexed books" disabled={settingsDisabled || !subjectBooks.length}
                        onChange={(value) => setTutorBookId(value === allBooks ? "" : value)} />
                  </div>
                  <div className="field"><label htmlFor="voice-grade">Grade level</label>
                    <SelectField id="voice-grade" value={grade} onChange={chooseGrade} options={gradeOptions}
                      icon={GraduationCap} disabled={settingsDisabled} />
                  </div>
                </div>
              </section>
              <VoiceTutor key={`${subject}/${tutorBookId}/${grade}`} subject={subject} bookId={tutorBookId} grade={grade}
                ready={Boolean(catalog?.ai_configured && subjectBooks.length)} />
            </div>
          ) : (
            <section className="panel library-panel">
              <div className="panel-heading">
                <span className="heading-icon"><LibraryBig size={20} /></span>
                <div><h2>{selectedSubject?.name ?? "Books"}</h2><p>{subjectBooks.length} indexed {subjectBooks.length === 1 ? "book" : "books"}</p></div>
                <div className="library-filter"><SelectField label="Library subject" value={selectedSubject ? subject : ""}
                  disabled={settingsDisabled} onChange={chooseSubject} options={subjectOptions} icon={Layers}
                  placeholder="Select a subject" /></div>
              </div>
              <div className="books">
                {subjectBooks.map((book) => <div className="book-row" key={book.id}>
                  <span className="heading-icon muted"><BookOpen size={20} /></span>
                  <div><h3>{book.title}</h3><p>{book.filename} · {book.chunk_count} passages · {grades.filter((value) => book.grades.includes(value)).join(", ") || "Grade unassigned"}</p></div>
                  <div className="book-actions">
                    <button type="button" className="button secondary" aria-label={`View ${book.title}`}
                      onClick={() => setReadingBook(book)}>View</button>
                    <button type="button" className="button secondary" aria-label={`Tutor access for ${book.title}`}
                      onClick={() => openSharing(book)}>Tutor access</button>
                    <button type="button" className="button secondary" disabled={settingsDisabled}
                      aria-label={book.grades.length ? undefined : `Set grade for ${book.title}`}
                      onClick={() => useIndexedBook(book)}>{book.grades.length ? "Use book" : "Set grade"}</button>
                  </div>
                </div>)}
                {subjectBooks.length === 0 && <div className="library-empty">
                  <BookOpen size={30} /><h3>No books in this subject yet</h3>
                  <button type="button" className="button secondary" onClick={() => openBookDialog()} disabled={settingsDisabled}>
                    <BookPlus size={17} /> Upload book
                  </button>
                </div>}
              </div>
            </section>
          )}
        </div>
      </main>

      {readingBook && <BookReader key={readingBook.id} book={readingBook} onClose={() => setReadingBook(null)} />}

      <dialog ref={dialog} className="upload-dialog" aria-labelledby="upload-heading"
        onCancel={(event) => { if (uploading) event.preventDefault(); }}>
        <div className="dialog-header">
          <div><h2 id="upload-heading">{assigningBook ? "Set textbook grade" : "Upload a textbook"}</h2>
            {assigningBook && <p>{assigningBook.title}</p>}</div>
          <button type="button" className="icon-button" aria-label="Close textbook dialog" disabled={uploading} onClick={() => dialog.current?.close()}><X size={20} /></button>
        </div>
        <form onSubmit={saveTextbook} ref={uploadForm}>
          <fieldset disabled={uploading}>
            <legend className="sr-only">Book details</legend>
            {!assigningBook && <div className="field"><label htmlFor="upload-subject">Subject</label>
              <SelectField id="upload-subject" value={uploadSubject} onChange={setUploadSubject}
                disabled={uploading} options={subjectOptions} icon={Layers} />
            </div>}
            <div className="field"><label htmlFor="upload-grade">Grade level</label>
              <SelectField id="upload-grade" value={uploadGrade} onChange={setUploadGrade}
                disabled={uploading} options={gradeOptions} icon={GraduationCap} />
            </div>
            {!assigningBook && <>
              <div className="field"><label htmlFor="book-title">Book title <span className="optional">(optional)</span></label>
                <input id="book-title" name="title" maxLength={140} placeholder="Uses the filename if left blank" />
              </div>
              <label className="file-picker">
                <input name="file" type="file" accept=".pdf,.txt,.jpg,.jpeg,.png" required onChange={(event) => setUploadFile(event.target.files?.[0] ?? null)} />
                <UploadCloud size={25} /><strong>{uploadFile?.name ?? "Choose a book file"}</strong>
                <span>PDF, JPG, PNG, or UTF-8 text, up to 20 MB. Scans are read with OCR.</span>
              </label>
            </>}
          </fieldset>
          {uploadError && <p className="message error" role="alert">{uploadError}</p>}
          <div className="dialog-actions">
            <button type="button" className="button secondary" disabled={uploading} onClick={() => dialog.current?.close()}>Cancel</button>
            <button className="button primary" disabled={uploading || (!assigningBook && (!uploadFile || !catalog?.ai_configured))}>
              {uploading && <LoaderCircle size={17} className="spin" />}
              {assigningBook ? (uploading ? "Saving grade…" : "Save grade") : (uploading ? "Indexing book…" : "Upload and index")}
            </button>
          </div>
        </form>
      </dialog>
      <dialog ref={sharingDialog} className="upload-dialog" aria-labelledby="tutor-sharing-heading"
        onCancel={(event) => { if (sharingBusy) event.preventDefault(); }}>
        <div className="dialog-header">
          <div><h2 id="tutor-sharing-heading">Student tutor access</h2><p>{sharingBook?.title}</p></div>
          <button type="button" className="icon-button" aria-label="Close tutor access" disabled={sharingBusy}
            onClick={() => sharingDialog.current?.close()}><X size={20} /></button>
        </div>
        <div className="sharing-body">
          <p>Choose which classrooms can use this textbook in the AI Personal Tutor.</p>
          {catalog?.tutor_sharing.classrooms.map((room) => (
            <label className="sharing-room" key={room.id}>
              <input type="checkbox" disabled={sharingBusy}
                checked={catalog.tutor_sharing.books.some((item) => item.classroom_id === room.id && item.id === sharingBook?.id)}
                onChange={(event) => void changeSharing(room.id, event.target.checked)} />
              {room.name}
            </label>
          ))}
          {catalog?.tutor_sharing.classrooms.length === 0 && <p>No classroom is available to this account.</p>}
          {sharingError && <p className="message error" role="alert">{sharingError}</p>}
        </div>
      </dialog>
    </div>
  );
}
