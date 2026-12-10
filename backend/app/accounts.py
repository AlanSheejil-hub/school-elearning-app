from hashlib import scrypt, sha256
from hmac import compare_digest
import os
from secrets import token_bytes, token_urlsafe
from typing import Annotated

from fastapi import APIRouter, Cookie, Depends, HTTPException, Response
from pydantic import BaseModel, StringConstraints

from .db import connect

router = APIRouter(prefix="/api")
COOKIE = "lesson_studio_session"
SESSION_AGE = 8 * 60 * 60
DEMO_USERS = (
    ("teacher@lessonstudio.demo", "Ms. Rao", "teacher"),
    ("student@lessonstudio.demo", "Aarav", "student"),
)


def demo_enabled() -> bool:
    return os.getenv("DEMO_ACCOUNTS_ENABLED") == "true"


def password_hash(password: str, salt: bytes) -> bytes:
    return scrypt(password.encode("utf-8"), salt=salt, n=2**14, r=8, p=1)


def initialize():
    with connect() as connection:
        connection.execute("SELECT pg_advisory_xact_lock(827341022)")
        for statement in (
            """CREATE TABLE IF NOT EXISTS studio_accounts (
                id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
                email text UNIQUE NOT NULL, name text NOT NULL,
                role text NOT NULL CHECK (role IN ('teacher', 'student')),
                password_salt bytea NOT NULL, password_hash bytea NOT NULL,
                is_demo boolean NOT NULL DEFAULT false
            )""",
            """CREATE TABLE IF NOT EXISTS studio_sessions (
                token_hash text PRIMARY KEY,
                account_id uuid NOT NULL REFERENCES studio_accounts(id) ON DELETE CASCADE,
                expires_at timestamptz NOT NULL
            )""",
            """CREATE TABLE IF NOT EXISTS classrooms (
                id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
                code text UNIQUE NOT NULL, name text NOT NULL
            )""",
            """CREATE TABLE IF NOT EXISTS classroom_members (
                classroom_id uuid REFERENCES classrooms(id) ON DELETE CASCADE,
                account_id uuid REFERENCES studio_accounts(id) ON DELETE CASCADE,
                PRIMARY KEY (classroom_id, account_id)
            )""",
            """CREATE TABLE IF NOT EXISTS classroom_tutor_books (
                classroom_id uuid NOT NULL REFERENCES classrooms(id) ON DELETE CASCADE,
                book_id uuid NOT NULL REFERENCES books(id) ON DELETE CASCADE,
                PRIMARY KEY (classroom_id, book_id)
            )""",
            """CREATE TABLE IF NOT EXISTS classroom_quizzes (
                id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
                classroom_id uuid NOT NULL REFERENCES classrooms(id),
                author_id uuid NOT NULL REFERENCES studio_accounts(id),
                title text NOT NULL, subject text NOT NULL, grade text NOT NULL,
                questions jsonb NOT NULL, sources jsonb NOT NULL,
                published_at timestamptz NOT NULL DEFAULT now(),
                request_id uuid NOT NULL
            )""",
            """CREATE TABLE IF NOT EXISTS classroom_mind_maps (
                id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
                classroom_id uuid NOT NULL REFERENCES classrooms(id),
                author_id uuid NOT NULL REFERENCES studio_accounts(id),
                title text NOT NULL, subject text NOT NULL, grade text NOT NULL,
                branches jsonb NOT NULL, sources jsonb NOT NULL,
                published_at timestamptz NOT NULL DEFAULT now(),
                request_id uuid NOT NULL,
                UNIQUE (author_id, classroom_id, request_id)
            )""",
            """CREATE TABLE IF NOT EXISTS quiz_attempts (
                quiz_id uuid REFERENCES classroom_quizzes(id) ON DELETE CASCADE,
                student_id uuid REFERENCES studio_accounts(id) ON DELETE CASCADE,
                answers jsonb NOT NULL, score integer NOT NULL CHECK (score >= 0),
                submitted_at timestamptz NOT NULL DEFAULT now(),
                PRIMARY KEY (quiz_id, student_id)
            )""",
        ):
            connection.execute(statement)
        connection.execute("ALTER TABLE classroom_quizzes DROP CONSTRAINT IF EXISTS classroom_quizzes_author_id_request_id_key")
        connection.execute("ALTER TABLE classrooms ADD COLUMN IF NOT EXISTS grade text NOT NULL DEFAULT 'General'")
        connection.execute("""
            CREATE UNIQUE INDEX IF NOT EXISTS classroom_quiz_publication_key
            ON classroom_quizzes (author_id, classroom_id, request_id)
        """)
        if not demo_enabled():
            return
        for email, name, role in DEMO_USERS:
            if connection.execute("SELECT 1 FROM studio_accounts WHERE email = %s", (email,)).fetchone():
                continue
            salt = token_bytes(16)
            connection.execute(
                """INSERT INTO studio_accounts (email, name, role, password_salt, password_hash, is_demo)
                   VALUES (%s, %s, %s, %s, %s, true)""",
                (email, name, role, salt, password_hash("LessonDemo2026", salt)),
            )
        connection.execute("""
            INSERT INTO classrooms (code, name) VALUES ('demo-7a', 'Grade 7 · Classroom A')
            ON CONFLICT (code) DO NOTHING
        """)
        connection.execute("UPDATE classrooms SET grade = 'Grade 7' WHERE code = 'demo-7a' AND grade = 'General'")
        connection.execute(
            """INSERT INTO classroom_members (classroom_id, account_id)
               SELECT c.id, a.id FROM classrooms c CROSS JOIN studio_accounts a
               WHERE c.code = 'demo-7a' AND a.is_demo AND a.email = ANY(%s)
               ON CONFLICT DO NOTHING""",
            ([user[0] for user in DEMO_USERS],),
        )


def lookup_session(token: str | None) -> dict | None:
    if not token or len(token) != 43:
        return None
    with connect() as connection:
        return connection.execute(
            """SELECT a.id, a.email, a.name, a.role
               FROM studio_sessions s JOIN studio_accounts a ON s.account_id = a.id
               WHERE s.token_hash = %s AND s.expires_at > now() AND (%s OR NOT a.is_demo)""",
            (sha256(token.encode()).hexdigest(), demo_enabled()),
        ).fetchone()


SessionCookie = Annotated[str | None, Cookie(alias=COOKIE)]


def authenticated(token: SessionCookie = None):
    if account := lookup_session(token):
        return account
    raise HTTPException(401, "Sign in to continue.")


def teacher(account: Annotated[dict, Depends(authenticated)]):
    if account["role"] != "teacher":
        raise HTTPException(403, "This feature is available to teachers.")
    return account


def student(account: Annotated[dict, Depends(authenticated)]):
    if account["role"] != "student":
        raise HTTPException(403, "This feature is available to students.")
    return account


class Credentials(BaseModel):
    email: Annotated[str, StringConstraints(strip_whitespace=True, min_length=3, max_length=254)]
    password: Annotated[str, StringConstraints(min_length=1, max_length=128)]


@router.get("/session")
def get_session(token: SessionCookie = None):
    return {"account": lookup_session(token), "demo_enabled": demo_enabled()}


@router.post("/sign-in")
def sign_in(credentials: Credentials, response: Response, token: SessionCookie = None):
    with connect() as connection:
        account = connection.execute(
            """SELECT id, email, name, role, password_salt, password_hash
               FROM studio_accounts WHERE email = %s AND (%s OR NOT is_demo)""",
            (credentials.email.lower(), demo_enabled()),
        ).fetchone()
        digest = password_hash(credentials.password, account["password_salt"] if account else bytes(16))
        if not account or not compare_digest(digest, account["password_hash"]):
            raise HTTPException(401, "Email or password is incorrect.")
        connection.execute("DELETE FROM studio_sessions WHERE expires_at <= now()")
        if token:
            connection.execute("DELETE FROM studio_sessions WHERE token_hash = %s", (sha256(token.encode()).hexdigest(),))
        token = token_urlsafe(32)
        connection.execute(
            """INSERT INTO studio_sessions (token_hash, account_id, expires_at)
               VALUES (%s, %s, now() + %s * interval '1 second')""",
            (sha256(token.encode()).hexdigest(), account["id"], SESSION_AGE),
        )
    response.set_cookie(COOKIE, token, max_age=SESSION_AGE, httponly=True, samesite="strict",
                        secure=os.getenv("SECURE_SESSION_COOKIE") == "true")
    return {"account": {key: account[key] for key in ("id", "email", "name", "role")}}


@router.post("/sign-out")
def sign_out(response: Response, token: SessionCookie = None):
    if token:
        with connect() as connection:
            connection.execute("DELETE FROM studio_sessions WHERE token_hash = %s", (sha256(token.encode()).hexdigest(),))
    response.delete_cookie(COOKIE, httponly=True, samesite="strict", secure=os.getenv("SECURE_SESSION_COOKIE") == "true")
    return {"signed_out": True}
