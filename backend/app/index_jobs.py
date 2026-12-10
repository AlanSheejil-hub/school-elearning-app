import logging
from threading import Event, Thread
from typing import Literal
from uuid import UUID

from fastapi import HTTPException
from psycopg import Error as DatabaseError
from pydantic import BaseModel

from . import ai, db, ocr
from .library import BookError

log = logging.getLogger(__name__)
JOB_FIELDS = "id, title, subject, grade, status, pages_read, page_count, book_id, error"


class IndexJob(BaseModel):
    id: UUID
    title: str
    subject: str
    grade: str | None
    status: Literal["queued", "reading", "indexing", "ready", "failed"]
    pages_read: int
    page_count: int
    book_id: UUID | None
    error: str | None


def initialize():
    with db.connect() as connection:
        connection.execute("SELECT pg_advisory_xact_lock(827341023)")
        connection.execute("""
            CREATE TABLE IF NOT EXISTS book_index_jobs (
                id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
                account_id uuid NOT NULL REFERENCES studio_accounts (id) ON DELETE CASCADE,
                title text NOT NULL, filename text NOT NULL, subject text NOT NULL,
                file_hash text NOT NULL, embedding_profile text NOT NULL,
                file_data bytea,
                status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'reading', 'indexing', 'ready', 'failed')),
                pages_read integer NOT NULL DEFAULT 0, page_count integer NOT NULL,
                book_id uuid REFERENCES books (id) ON DELETE SET NULL,
                error text,
                created_at timestamptz NOT NULL DEFAULT now()
            )
        """)
        connection.execute("ALTER TABLE book_index_jobs ADD COLUMN IF NOT EXISTS grade text")
        connection.execute("""
            CREATE UNIQUE INDEX IF NOT EXISTS active_book_index_job_grade
            ON book_index_jobs (account_id, subject, file_hash, embedding_profile, grade) NULLS NOT DISTINCT
            WHERE status IN ('queued', 'reading', 'indexing')
        """)
        connection.execute("DROP INDEX IF EXISTS active_book_index_job")


def queue_book(account_id, title, filename, subject, file_hash, profile, data, page_count, *, grade=None) -> IndexJob:
    with db.connect() as connection:
        row = connection.execute(
            f"""INSERT INTO book_index_jobs
                (account_id, title, filename, subject, file_hash, embedding_profile, file_data, page_count, grade)
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s)
                ON CONFLICT (account_id, subject, file_hash, embedding_profile, grade)
                WHERE status IN ('queued', 'reading', 'indexing') DO NOTHING
                RETURNING {JOB_FIELDS}""",
            (account_id, title, filename, subject, file_hash, profile, data, page_count, grade),
        ).fetchone()
        if row is None:
            row = connection.execute(
                f"""SELECT {JOB_FIELDS} FROM book_index_jobs
                    WHERE account_id = %s AND subject = %s AND file_hash = %s AND embedding_profile = %s
                    AND grade IS NOT DISTINCT FROM %s
                    ORDER BY created_at DESC LIMIT 1""",
                (account_id, subject, file_hash, profile, grade),
            ).fetchone()
    return IndexJob.model_validate(row)


def list_jobs(account_id, profile) -> list[IndexJob]:
    with db.connect() as connection:
        rows = connection.execute(
            f"""SELECT {JOB_FIELDS} FROM book_index_jobs
                WHERE account_id = %s AND embedding_profile = %s
                ORDER BY (status IN ('queued', 'reading', 'indexing')) DESC, created_at DESC LIMIT 12""",
            (account_id, profile),
        ).fetchall()
    return [IndexJob.model_validate(row) for row in rows]


def process_job(connection, job):
    def update_progress(pages_read: int, page_count: int):
        connection.execute(
            "UPDATE book_index_jobs SET status = 'reading', pages_read = %s, page_count = %s WHERE id = %s",
            (pages_read, page_count, job["id"]),
        )
        connection.commit()

    def finish(status: str, book_id=None, error=None):
        connection.execute(
            """UPDATE book_index_jobs SET status = %s, book_id = %s, error = %s, file_data = NULL
               WHERE id = %s""",
            (status, book_id, error, job["id"]),
        )
        connection.commit()

    try:
        profile = ai.embedding_profile()
        if job["embedding_profile"] != profile:
            raise BookError("The embedding provider changed. Upload the scan again with the current provider.")
        book = db.find_book(
            job["subject"], job["file_hash"], profile, grade=job["grade"], original=job["file_data"],
        )
        if book is None:
            passages = ocr.extract_scanned_book(job["file_data"], job["filename"], update_progress)
            connection.execute("UPDATE book_index_jobs SET status = 'indexing' WHERE id = %s", (job["id"],))
            connection.commit()
            embeddings = ai.embed([passage.text for passage in passages])
            book, _ = db.save_book(
                job["subject"], job["title"], job["filename"], job["file_hash"], profile, passages, embeddings,
                grade=job["grade"], original=job["file_data"],
            )
        finish("ready", book_id=book["id"])
    except DatabaseError:
        raise
    except (BookError, HTTPException) as exc:
        finish("failed", error=exc.detail if isinstance(exc, HTTPException) else str(exc))
    except Exception:
        log.exception("Could not index scanned book %s", job["id"])
        finish("failed", error="Indexing the scan failed. Try uploading the book again.")


def run_next() -> bool:
    with db.connect() as connection:
        locked = connection.execute("SELECT pg_try_advisory_lock(827341024) AS locked").fetchone()["locked"]
        if not locked:
            return False
        job = connection.execute("""
            SELECT * FROM book_index_jobs WHERE status IN ('queued', 'reading', 'indexing')
            ORDER BY created_at LIMIT 1
        """).fetchone()
        connection.commit()
        if job is None:
            return False
        # The session lock lasts until this connection closes. An interrupted job can then be claimed again.
        process_job(connection, job)
        return True


def start_worker() -> Event:
    stop = Event()

    def work():
        while not stop.is_set():
            try:
                if run_next():
                    continue
            except DatabaseError:
                log.exception("Indexing worker lost its database connection")
            stop.wait(2)

    Thread(target=work, name="book-ocr-indexer", daemon=True).start()
    return stop
