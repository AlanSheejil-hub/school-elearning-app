import { ChevronDown, FileCheck2 } from "lucide-react";
import { CitationLinks } from "./citation-links";

type PaperQuestion = { text: string; choices: string[]; answer: string; marks: number; source_ids: number[] };
export type Paper = {
  total_marks: number;
  duration_minutes: number;
  sections: { heading: string; questions: PaperQuestion[] }[];
};
export function QuestionPaper({ title, subject, grade, difficulty, paper }: {
  title: string; subject?: string; grade: string; difficulty?: string; paper: Paper;
}) {
  const questions = paper.sections.flatMap((section) => section.questions);
  return <section className="paper-preview" aria-labelledby="paper-title">
    <header className="paper-heading">
      <p className="paper-subject">{[subject, grade === "General" ? null : grade].filter(Boolean).join(" · ")}</p>
      <h2 id="paper-title">{title}</h2>
      <dl className="paper-facts">
        <div><dt>Total marks</dt><dd>{paper.total_marks}</dd></div>
        <div><dt>Suggested time</dt><dd>{paper.duration_minutes} min</dd></div>
        {difficulty && <div><dt>Difficulty</dt><dd>{difficulty}</dd></div>}
      </dl>
    </header>
    <div className="paper-student-info"><span>Name <i /></span><span>Date <i /></span></div>
    <p className="paper-instruction">Answer all questions. Marks are shown next to each question.</p>
    {paper.sections.map((section, index) => {
      const start = 1 + paper.sections.slice(0, index).reduce((count, previous) => count + previous.questions.length, 0);
      const marks = section.questions.reduce((sum, question) => sum + question.marks, 0);
      return <section className="paper-section" key={section.heading}>
        <div className="paper-section-heading"><h3>{section.heading}</h3><span>{marks} marks</span></div>
        <ol className="paper-questions" start={start}>
          {section.questions.map((question, offset) => (
            <li key={offset}>
              <div className="paper-prompt">
                <span>{question.text}</span>
                <span className="paper-mark">{question.marks} {question.marks === 1 ? "mark" : "marks"}</span>
              </div>
              {!!question.choices.length && <ol type="A" className="paper-choices">
                {question.choices.map((choice, number) => <li key={number}>{choice}</li>)}
              </ol>}
              <CitationLinks ids={question.source_ids} />
            </li>
          ))}
        </ol>
      </section>;
    })}
    <details className="quiz-key paper-key">
      <summary>
        <span className="quiz-key-icon"><FileCheck2 size={18} aria-hidden /></span>
        <span>Answer key and marking guidance</span>
        <ChevronDown className="quiz-key-chevron" size={17} aria-hidden />
      </summary>
      <ol>{questions.map((question, index) => <li key={index}>{question.answer} <strong>[{question.marks}]</strong></li>)}</ol>
    </details>
  </section>;
}

