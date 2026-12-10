"use client";

import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { api } from "./api-client";

type PassageBatch = {
  passages: { passage: number; page: number | null; text: string }[];
  total: number;
  limit: number;
};

type ReadableBook = { id: string; title: string; filename: string; has_original: boolean };

export function BookReader({ book, onClose }: { book: ReadableBook; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [showOriginal, setShowOriginal] = useState(book.has_original);
  const fileUrl = `/api/book-file?${new URLSearchParams({ book_id: book.id })}`;
  const isImage = /\.(jpe?g|png)$/i.test(book.filename);

  useEffect(() => {
    if (dialog.current && !dialog.current.open) dialog.current.showModal();
  }, []);

  return <dialog ref={dialog} className={showOriginal ? "book-reader book-reader-original" : "book-reader"}
    aria-labelledby="book-reader-title" onClose={onClose}>
    <header>
      <div className="dialog-header">
        <div><h2 id="book-reader-title">{book.title}</h2><p>{book.has_original ? book.filename : "Indexed text"}</p></div>
        <button type="button" className="icon-button" aria-label="Close book viewer" onClick={() => dialog.current?.close()}>
          <X size={20} aria-hidden />
        </button>
      </div>
      {book.has_original && <div className="book-reader-toolbar">
        <button type="button" className="button secondary" aria-pressed={showOriginal} onClick={() => setShowOriginal(true)}>Original file</button>
        <button type="button" className="button secondary" aria-pressed={!showOriginal} onClick={() => setShowOriginal(false)}>Indexed text</button>
        {showOriginal && <a className="text-button" href={fileUrl} target="_blank" rel="noopener noreferrer">Open in new tab</a>}
      </div>}
    </header>
    {showOriginal ? (isImage
      ? <div className="book-original-image"><img src={fileUrl} alt={`Original scan of ${book.title}`} /></div>
      : <iframe className="book-original-frame" src={fileUrl} title={`Original file for ${book.title}`} />
    ) : <IndexedBookText bookId={book.id} />}
  </dialog>;
}

function IndexedBookText({ bookId }: { bookId: string }) {
  const content = useRef<HTMLDivElement>(null);
  const [offset, setOffset] = useState(0);
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<PassageBatch | { error: string } | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    const query = new URLSearchParams({ book_id: bookId, offset: String(offset) });
    api<PassageBatch>(`book-passages?${query}`, { signal: controller.signal })
      .then((batch) => {
        if (!controller.signal.aborted) setResult(batch);
      })
      .catch((error: Error) => {
        if (!controller.signal.aborted) setResult({ error: error.message });
      });
    return () => controller.abort();
  }, [bookId, offset, attempt]);

  function changePage(nextOffset: number) {
    content.current?.focus();
    if (content.current) content.current.scrollTop = 0;
    setResult(null);
    setOffset(nextOffset);
  }

  const batch = result && "passages" in result ? result : null;
  const lastPassage = offset + (batch?.passages.length ?? 0);

  return <div className="book-indexed-text">
    <div className="book-reader-content" ref={content} tabIndex={0} role="region" aria-label="Book text">
      {!result ? <p role="status">Loading book text…</p>
        : "error" in result ? <div className="message error" role="alert">
          {result.error}
          <button type="button" className="text-button" onClick={() => {
            setResult(null);
            setAttempt((count) => count + 1);
          }}>Retry</button>
        </div>
        : result.passages.map(({ passage, page, text }) => <section key={passage}>
          <h3>{page !== null && `Page ${page} · `}Passage {passage}</h3>
          <p>{text}</p>
        </section>)}
    </div>
    {batch && batch.total > batch.limit && <footer className="book-reader-navigation">
      <span>Passages {offset + 1}–{lastPassage} of {batch.total}</span>
      <button type="button" className="button secondary" disabled={offset === 0}
        onClick={() => changePage(Math.max(0, offset - batch.limit))}><ChevronLeft size={17} aria-hidden /> Previous</button>
      <button type="button" className="button secondary" disabled={lastPassage >= batch.total}
        onClick={() => changePage(lastPassage)}>Next <ChevronRight size={17} aria-hidden /></button>
    </footer>}
  </div>;
}
