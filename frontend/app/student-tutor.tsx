"use client";

import { BookOpen, GraduationCap } from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "./api-client";
import { SelectField } from "./select-field";
import { VoiceTutor } from "./voice-tutor";
import type { SimulationLesson } from "./simulation-lesson";

export type TutorCatalog = {
  classrooms: { id: string; name: string; grade: string }[];
  books: { classroom_id: string; id: string; title: string; subject: string }[];
};
type StudentCatalog = TutorCatalog & { service_error: string | null };

export function StudentTutor({ onUseAudio, onOpenSimulation }: {
  onUseAudio?: () => void; onOpenSimulation: (lesson: SimulationLesson) => void;
}) {
  const [catalog, setCatalog] = useState<StudentCatalog | null>(null);
  const [selected, setSelected] = useState("");
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const books = catalog?.books ?? [];
  const book = books.find((item) => `${item.classroom_id}/${item.id}` === selected);
  const classroom = catalog?.classrooms.find((item) => item.id === book?.classroom_id);

  useEffect(() => {
    const controller = new AbortController();
    void api<StudentCatalog>("student-tutor", { signal: controller.signal, cache: "no-store" }).then((data) => {
      if (controller.signal.aborted) return;
      setCatalog(data);
      setSelected(data.books[0] ? `${data.books[0].classroom_id}/${data.books[0].id}` : "");
    }).catch((failure) => {
      if (!controller.signal.aborted) setError((failure as Error).message);
    });
    return () => controller.abort();
  }, [retry]);

  if (error) return <div className="message error" role="alert">{error}
    <button type="button" className="text-button" onClick={() => { setError(""); setRetry((count) => count + 1); }}>
      Retry
    </button>
  </div>;
  if (!catalog) return <p role="status">Loading shared textbooks…</p>;
  if (!books.length) return <section className="panel student-tutor-empty">
    <span className="heading-icon"><BookOpen size={20} aria-hidden /></span>
    <h2>No shared textbooks yet</h2>
    <p>Ask your teacher to share a textbook with your classroom.</p>
  </section>;
  return <>
    {catalog.service_error && <p className="message" role="status">{catalog.service_error}</p>}
    <div className="voice-grid student-tutor-grid">
      <section className="panel">
        <div className="panel-heading">
          <span className="heading-icon"><GraduationCap size={20} aria-hidden /></span>
          <div><h2>Classroom sources</h2><p>{classroom?.name}</p></div>
        </div>
        <div className="voice-settings">
          <div className="field">
            <label htmlFor="student-tutor-book">Shared textbook</label>
            <SelectField id="student-tutor-book" icon={BookOpen} value={selected} onChange={setSelected}
              options={books.map((item) => ({
                value: `${item.classroom_id}/${item.id}`, label: item.title,
                detail: catalog.classrooms.find((room) => room.id === item.classroom_id)?.name,
              }))} />
          </div>
        </div>
      </section>
      {book && classroom && <VoiceTutor key={selected} subject={book.subject} bookId={book.id} grade={classroom.grade}
        classroomId={classroom.id} ready={!catalog.service_error} onUseAudio={onUseAudio} onOpenSimulation={onOpenSimulation} />}
    </div>
  </>;
}
