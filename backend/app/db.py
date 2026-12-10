from contextlib import contextmanager
import os

import psycopg
from psycopg.rows import dict_row

BOOK_FIELDS = "id, subject, title, filename, chunk_count, created_at"
BOOK_DETAILS = f"""
    {BOOK_FIELDS},
    ARRAY(SELECT grade FROM book_grades WHERE book_id = books.id ORDER BY grade) AS grades,
    EXISTS (SELECT 1 FROM book_files WHERE book_id = books.id) AS has_original
"""


@contextmanager
def connect():
    database_url = os.getenv("DATABASE_URL", "postgresql://school:school@127.0.0.1:5432/school")
    with psycopg.connect(database_url, connect_timeout=5, row_factory=dict_row) as connection:
        yield connection


def initialize():
    with connect() as connection:
        connection.execute("SELECT pg_advisory_xact_lock(827341021)")
        connection.execute("CREATE EXTENSION IF NOT EXISTS vector")
        connection.execute("""
            CREATE TABLE IF NOT EXISTS books (
                id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
                subject text NOT NULL,
                title text NOT NULL,
                filename text NOT NULL,
                file_hash text NOT NULL,
                chunk_count integer NOT NULL CHECK (chunk_count > 0),
                created_at timestamptz NOT NULL DEFAULT now()
            )
        """)
        connection.execute("""
            CREATE TABLE IF NOT EXISTS passages (
                book_id uuid NOT NULL REFERENCES books (id) ON DELETE CASCADE,
                ordinal integer NOT NULL,
                page integer,
                content text NOT NULL,
                embedding vector NOT NULL,
                PRIMARY KEY (book_id, ordinal)
            )
        """)
        connection.execute("""
            CREATE TABLE IF NOT EXISTS book_grades (
                book_id uuid NOT NULL REFERENCES books (id) ON DELETE CASCADE,
                grade text NOT NULL,
                PRIMARY KEY (book_id, grade)
            )
        """)
        connection.execute("""
            CREATE TABLE IF NOT EXISTS book_files (
                book_id uuid PRIMARY KEY REFERENCES books (id) ON DELETE CASCADE,
                file_data bytea NOT NULL
            )
        """)
        connection.execute("""
            ALTER TABLE books ADD COLUMN IF NOT EXISTS embedding_profile text NOT NULL
            DEFAULT 'openai:text-embedding-3-small'
        """)
        connection.execute("ALTER TABLE books DROP CONSTRAINT IF EXISTS books_subject_file_hash_key")
        connection.execute("""
            CREATE UNIQUE INDEX IF NOT EXISTS books_subject_file_profile_key
            ON books (subject, file_hash, embedding_profile)
        """)
        fixed_dimensions = connection.execute("""
            SELECT 1 FROM pg_attribute
            WHERE attrelid = 'passages'::regclass AND attname = 'embedding' AND atttypmod >= 0
        """).fetchone()
        if fixed_dimensions:
            connection.execute("ALTER TABLE passages ALTER COLUMN embedding TYPE vector")


def list_books(profile):
    with connect() as connection:
        return connection.execute(f"""
            SELECT {BOOK_DETAILS}
            FROM books WHERE embedding_profile = %s ORDER BY created_at DESC, id
        """, (profile,)).fetchall()


def read_book_file(book_id, profile):
    with connect() as connection:
        return connection.execute("""
            SELECT b.filename, f.file_data
            FROM books AS b JOIN book_files AS f ON f.book_id = b.id
            WHERE b.id = %s AND b.embedding_profile = %s
        """, (book_id, profile)).fetchone()


def read_book_passages(book_id, profile, offset, limit):
    with connect() as connection:
        return connection.execute("""
            SELECT b.chunk_count, p.page, p.ordinal + 1 AS passage, p.content AS text
            FROM books AS b JOIN passages AS p ON p.book_id = b.id
            WHERE b.id = %s AND b.embedding_profile = %s AND p.ordinal >= %s
            ORDER BY p.ordinal
            LIMIT %s
        """, (book_id, profile, offset, limit)).fetchall()


def _find_book(connection, subject, file_hash, profile):
    return connection.execute(
        f"SELECT {BOOK_FIELDS} FROM books WHERE subject = %s AND file_hash = %s AND embedding_profile = %s",
        (subject, file_hash, profile),
    ).fetchone()


def _with_book_details(connection, book, grade, original):
    if book is None:
        return None
    book_id = book["id"]
    if grade is not None:
        connection.execute(
            "INSERT INTO book_grades (book_id, grade) VALUES (%s, %s) ON CONFLICT DO NOTHING",
            (book_id, grade),
        )
    if original is not None:
        connection.execute(
            "INSERT INTO book_files (book_id, file_data) VALUES (%s, %s) ON CONFLICT DO NOTHING",
            (book_id, original),
        )
    return connection.execute(f"SELECT {BOOK_DETAILS} FROM books WHERE id = %s", (book_id,)).fetchone()


def find_book(subject, file_hash, profile, *, grade=None, original=None):
    with connect() as connection:
        return _with_book_details(connection, _find_book(connection, subject, file_hash, profile), grade, original)


def assign_book_grade(book_id, profile, grade):
    with connect() as connection:
        book = connection.execute(
            f"SELECT {BOOK_FIELDS} FROM books WHERE id = %s AND embedding_profile = %s",
            (book_id, profile),
        ).fetchone()
        return _with_book_details(connection, book, grade, None)


def save_book(subject, title, filename, file_hash, profile, passages, embeddings, *, grade=None, original=None):
    with connect() as connection:
        book = connection.execute(
            f"""
            INSERT INTO books (subject, title, filename, file_hash, embedding_profile, chunk_count)
            VALUES (%s, %s, %s, %s, %s, %s)
            ON CONFLICT (subject, file_hash, embedding_profile) DO NOTHING
            RETURNING {BOOK_FIELDS}
            """,
            (subject, title, filename, file_hash, profile, len(passages)),
        ).fetchone()
        if book is None:
            existing = _find_book(connection, subject, file_hash, profile)
            return _with_book_details(connection, existing, grade, original), True
        with connection.cursor() as cursor:
            cursor.executemany(
                """
                INSERT INTO passages (book_id, ordinal, page, content, embedding)
                VALUES (%s, %s, %s, %s, %s::vector)
                """,
                [
                    (book["id"], ordinal, passage.page, passage.text, str(embedding))
                    for ordinal, (passage, embedding) in enumerate(zip(passages, embeddings, strict=True))
                ],
            )
        return _with_book_details(connection, book, grade, original), False


def search(subject, book_id, profile, embedding, *, grade=None):
    book_filter = "AND b.id = %s" if book_id else ""
    grade_filter = """
        AND EXISTS (SELECT 1 FROM book_grades WHERE book_id = b.id AND grade = %s)
    """ if grade is not None else ""
    parameters = [str(embedding), subject, profile]
    if book_id:
        parameters.append(book_id)
    if grade is not None:
        parameters.append(grade)
    with connect() as connection:
        return connection.execute(
            f"""
            SELECT b.id AS book_id, b.title, p.page, p.ordinal, p.content,
                   p.embedding <=> %s::vector AS distance
            FROM books AS b
            JOIN passages AS p ON p.book_id = b.id
            WHERE b.subject = %s AND b.embedding_profile = %s {book_filter} {grade_filter}
            ORDER BY distance, b.id, p.ordinal
            LIMIT 8
            """,
            parameters,
        ).fetchall()
