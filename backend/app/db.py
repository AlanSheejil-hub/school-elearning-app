from contextlib import contextmanager
import os

import psycopg
from psycopg.rows import dict_row

BOOK_FIELDS = "id, subject, title, filename, chunk_count, created_at"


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
        return connection.execute(
            f"SELECT {BOOK_FIELDS} FROM books WHERE embedding_profile = %s ORDER BY created_at DESC",
            (profile,),
        ).fetchall()


def find_book(subject, file_hash, profile):
    with connect() as connection:
        return connection.execute(
            f"SELECT {BOOK_FIELDS} FROM books WHERE subject = %s AND file_hash = %s AND embedding_profile = %s",
            (subject, file_hash, profile),
        ).fetchone()


def save_book(subject, title, filename, file_hash, profile, passages, embeddings):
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
            return connection.execute(
                f"SELECT {BOOK_FIELDS} FROM books WHERE subject = %s AND file_hash = %s AND embedding_profile = %s",
                (subject, file_hash, profile),
            ).fetchone(), True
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
        return book, False


def search(subject, book_id, profile, embedding):
    book_filter = "AND b.id = %s" if book_id else ""
    parameters = [str(embedding), subject, profile]
    if book_id:
        parameters.append(book_id)
    with connect() as connection:
        return connection.execute(
            f"""
            SELECT b.id AS book_id, b.title, p.page, p.ordinal, p.content,
                   p.embedding <=> %s::vector AS distance
            FROM books AS b
            JOIN passages AS p ON p.book_id = b.id
            WHERE b.subject = %s AND b.embedding_profile = %s {book_filter}
            ORDER BY distance, b.id, p.ordinal
            LIMIT 8
            """,
            parameters,
        ).fetchall()
