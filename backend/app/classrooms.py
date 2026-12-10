from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException
from psycopg.types.json import Jsonb
from pydantic import BaseModel, Field, StrictInt, StringConstraints

from . import accounts, ai
from .ai import QuizQuestion
from .db import connect
from .library import Source

router = APIRouter(prefix="/api")
Account = Annotated[dict, Depends(accounts.authenticated)]
Teacher = Annotated[dict, Depends(accounts.teacher)]
Student = Annotated[dict, Depends(accounts.student)]


class Publication(BaseModel):
    classroom_id: UUID
    request_id: UUID
    title: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=250)]
    subject: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)]
    grade: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=30)]
    sources: list[Source] = Field(min_length=1, max_length=20)


class QuizPublication(Publication):
    questions: list[QuizQuestion] = Field(min_length=1, max_length=30)


class MindMapPublication(Publication):
    branches: list[ai.MindMapBranch] = Field(min_length=3, max_length=5)


class MindMapSelection(BaseModel):
    map_id: UUID
    branch_index: Annotated[StrictInt, Field(ge=0)] | None = None
    point_index: Annotated[StrictInt, Field(ge=0)] | None = None


class Submission(BaseModel):
    quiz_id: UUID
    answers: list[StrictInt] = Field(min_length=1, max_length=30)


class TutorShare(BaseModel):
    classroom_id: UUID
    book_id: UUID
    shared: bool


def tutor_catalog(account_id: UUID, profile: str):
    with connect() as connection:
        rooms = connection.execute(
            """SELECT c.id, c.name, c.grade FROM classrooms c JOIN classroom_members m ON m.classroom_id = c.id
               WHERE m.account_id = %s ORDER BY c.name""",
            (account_id,),
        ).fetchall()
        books = connection.execute(
            """SELECT s.classroom_id, b.id, b.title, b.subject
               FROM classroom_tutor_books s JOIN books b ON b.id = s.book_id
               JOIN classroom_members m ON m.classroom_id = s.classroom_id
               WHERE m.account_id = %s AND b.embedding_profile = %s ORDER BY b.title, b.id""",
            (account_id, profile),
        ).fetchall()
    return {"classrooms": rooms, "books": books}


def tutor_book_context(account_id: UUID, classroom_id: UUID, book_id: UUID, profile: str):
    with connect() as connection:
        context = connection.execute(
            """SELECT b.subject, c.grade FROM classroom_tutor_books s
               JOIN classrooms c ON c.id = s.classroom_id
               JOIN classroom_members m ON m.classroom_id = s.classroom_id
               JOIN books b ON b.id = s.book_id
               WHERE m.account_id = %s AND s.classroom_id = %s AND s.book_id = %s AND b.embedding_profile = %s""",
            (account_id, classroom_id, book_id, profile),
        ).fetchone()
    if context is None:
        raise HTTPException(404, "This textbook is not shared with your classroom.")
    return context


@router.post("/tutor-sharing")
def share_tutor_book(request: TutorShare, account: Teacher):
    with connect() as connection:
        target = connection.execute(
            """SELECT 1 FROM classroom_members m CROSS JOIN books b
               WHERE m.account_id = %s AND m.classroom_id = %s AND b.id = %s""",
            (account["id"], request.classroom_id, request.book_id),
        ).fetchone()
        if target is None:
            raise HTTPException(404, "The textbook or classroom is not available.")
        if request.shared:
            connection.execute(
                "INSERT INTO classroom_tutor_books (classroom_id, book_id) VALUES (%s, %s) ON CONFLICT DO NOTHING",
                (request.classroom_id, request.book_id),
            )
        else:
            connection.execute(
                "DELETE FROM classroom_tutor_books WHERE classroom_id = %s AND book_id = %s",
                (request.classroom_id, request.book_id),
            )
    return {"shared": request.shared}


def member_quiz(connection, quiz_id: UUID, account_id: UUID):
    quiz = connection.execute(
        """SELECT q.* FROM classroom_quizzes q JOIN classroom_members m ON m.classroom_id = q.classroom_id
           WHERE q.id = %s AND m.account_id = %s""",
        (quiz_id, account_id),
    ).fetchone()
    if quiz is None:
        raise HTTPException(404, "This assignment is not available to your account.")
    return quiz


def feedback(quiz: dict, attempt: dict | None):
    if attempt is None:
        return None
    questions = quiz["questions"]
    return {
        **attempt,
        "review": [
            {"correct_choice": question["correct_choice"], "source_ids": question["source_ids"]}
            for question in questions
        ],
        "sources": quiz["sources"],
    }


@router.get("/classroom")
def classroom_dashboard(account: Account):
    with connect() as connection:
        classes = connection.execute(
            """SELECT c.id, c.name FROM classrooms c JOIN classroom_members m ON m.classroom_id = c.id
               WHERE m.account_id = %s ORDER BY c.name""",
            (account["id"],),
        ).fetchall()
        rows = connection.execute(
            """SELECT q.id, q.classroom_id, q.title, q.subject, q.grade, q.published_at,
                      jsonb_array_length(q.questions) AS question_count,
                      own.score, own.submitted_at,
                      CASE WHEN %s THEN (SELECT count(*) FROM quiz_attempts a WHERE a.quiz_id = q.id) END AS submissions
               FROM classroom_quizzes q JOIN classroom_members m ON m.classroom_id = q.classroom_id
               LEFT JOIN quiz_attempts own ON own.quiz_id = q.id AND own.student_id = m.account_id
               WHERE m.account_id = %s ORDER BY q.published_at DESC""",
            (account["role"] == "teacher", account["id"]),
        ).fetchall()
        mind_maps = connection.execute(
            """SELECT p.id, p.classroom_id, p.title, p.subject, p.grade, p.published_at
               FROM classroom_mind_maps p JOIN classroom_members m ON m.classroom_id = p.classroom_id
               WHERE m.account_id = %s ORDER BY p.published_at DESC""",
            (account["id"],),
        ).fetchall()
    return {"classes": classes, "assignments": rows, "mind_maps": mind_maps}


@router.post("/publish-quiz")
def publish_quiz(request: QuizPublication, account: Teacher):
    source_ids = {source.id for source in request.sources}
    if len(source_ids) != len(request.sources) or any(
        not question.question.strip() or len(question.choices) != 4
        or len({choice.strip().casefold() for choice in question.choices}) != 4
        or any(not choice.strip() for choice in question.choices)
        or not 0 <= question.correct_choice < 4
        or not question.source_ids or not set(question.source_ids) <= source_ids
        for question in request.questions
    ):
        raise HTTPException(422, "The quiz needs four choices, one correct answer, and valid sources for each question.")
    with connect() as connection:
        quiz = connection.execute(
            """INSERT INTO classroom_quizzes
                   (classroom_id, author_id, title, subject, grade, questions, sources, request_id)
               SELECT classroom_id, account_id, %s, %s, %s, %s, %s, %s FROM classroom_members
               WHERE classroom_id = %s AND account_id = %s
               ON CONFLICT (author_id, classroom_id, request_id) DO NOTHING RETURNING id""",
            (request.title, request.subject, request.grade,
             Jsonb([question.model_dump() for question in request.questions]),
             Jsonb([source.model_dump(mode="json") for source in request.sources]), request.request_id,
             request.classroom_id, account["id"]),
        ).fetchone()
        if quiz is None:
            quiz = connection.execute(
                """SELECT q.id FROM classroom_quizzes q JOIN classroom_members m ON m.classroom_id = q.classroom_id
                   WHERE q.author_id = %s AND q.request_id = %s AND q.classroom_id = %s AND m.account_id = %s""",
                (account["id"], request.request_id, request.classroom_id, account["id"]),
            ).fetchone()
        if quiz is None:
            raise HTTPException(404, "This classroom is not available to your account.")
    return quiz


@router.post("/publish-mind-map")
def publish_mind_map(request: MindMapPublication, account: Teacher):
    source_ids = {source.id for source in request.sources}
    if len(source_ids) != len(request.sources):
        raise HTTPException(422, "The mind map needs distinct textbook sources.")
    try:
        ai.validate_mind_map(request.title, request.branches, source_ids)
    except ai.InvalidMaterial as exc:
        raise HTTPException(422, exc.detail) from exc
    cited_ids = {source_id for branch in request.branches for source_id in branch.source_ids}
    with connect() as connection:
        mind_map = connection.execute(
            """INSERT INTO classroom_mind_maps
                   (classroom_id, author_id, title, subject, grade, branches, sources, request_id)
               SELECT classroom_id, account_id, %s, %s, %s, %s, %s, %s FROM classroom_members
               WHERE classroom_id = %s AND account_id = %s
               ON CONFLICT (author_id, classroom_id, request_id) DO NOTHING RETURNING id""",
            (request.title, request.subject, request.grade,
             Jsonb([branch.model_dump() for branch in request.branches]),
             Jsonb([source.model_dump(mode="json") for source in request.sources if source.id in cited_ids]),
             request.request_id, request.classroom_id, account["id"]),
        ).fetchone()
        if mind_map is None:
            mind_map = connection.execute(
                """SELECT p.id FROM classroom_mind_maps p JOIN classroom_members m ON m.classroom_id = p.classroom_id
                   WHERE p.author_id = %s AND p.request_id = %s AND p.classroom_id = %s AND m.account_id = %s""",
                (account["id"], request.request_id, request.classroom_id, account["id"]),
            ).fetchone()
        if mind_map is None:
            raise HTTPException(404, "This classroom is not available to your account.")
    return mind_map


def member_mind_map(map_id: UUID, account_id: UUID):
    with connect() as connection:
        mind_map = connection.execute(
            """SELECT p.id, p.title, p.subject, p.grade, p.branches, p.sources
               FROM classroom_mind_maps p JOIN classroom_members m ON m.classroom_id = p.classroom_id
               WHERE p.id = %s AND m.account_id = %s""",
            (map_id, account_id),
        ).fetchone()
    if mind_map is None:
        raise HTTPException(404, "This mind map is not available to your account.")
    return mind_map


@router.get("/published-mind-map")
def published_mind_map(id: UUID, account: Account):
    return member_mind_map(id, account["id"])


@router.post("/mind-map-explanation")
def explain_mind_map(request: MindMapSelection, account: Account):
    mind_map = member_mind_map(request.map_id, account["id"])
    title = mind_map["title"]
    topic = title
    context = []
    if request.branch_index is not None:
        if request.branch_index >= len(mind_map["branches"]):
            raise HTTPException(422, "Select a concept on this mind map.")
        branch = mind_map["branches"][request.branch_index]
        topic = branch["label"]
        context.append(title[:120])
        if request.point_index is not None:
            if request.point_index >= len(branch["points"]):
                raise HTTPException(422, "Select a concept on this mind map.")
            topic = branch["points"][request.point_index]
            context.insert(0, branch["label"][:120])
    elif request.point_index is not None:
        raise HTTPException(422, "Select a concept on this mind map.")
    question = f'Explain "{topic[:150]}" in the context of this mind map.'
    if context:
        question += f" Related topics are {' and '.join(context)}."
    sources = mind_map["sources"]
    reply = ai.answer_question(
        question, mind_map["subject"], mind_map["grade"], [],
        [{key: value for key, value in source.items() if key != "book_id"} for source in sources],
        mode="explain",
    )
    member_mind_map(request.map_id, account["id"])
    return {"answer": reply.answer, "sources": [source for source in sources if source["id"] in reply.source_ids]}


@router.get("/assignment")
def assignment(id: UUID, account: Account):
    with connect() as connection:
        quiz = member_quiz(connection, id, account["id"])
        questions = quiz["questions"]
        result = {
            **{key: quiz[key] for key in ("id", "title", "subject", "grade")},
            "questions": [{"question": question["question"], "choices": question["choices"]} for question in questions],
        }
        if account["role"] == "teacher":
            attempts = connection.execute(
                """SELECT a.name, t.score, t.answers, t.submitted_at FROM quiz_attempts t
                   JOIN studio_accounts a ON a.id = t.student_id WHERE t.quiz_id = %s ORDER BY t.submitted_at DESC""",
                (id,),
            ).fetchall()
            result["results"] = [
                {key: attempt[key] for key in ("name", "score", "submitted_at")} for attempt in attempts
            ]
            result["missed_counts"] = [
                sum(attempt["answers"][index] != question["correct_choice"] for attempt in attempts)
                for index, question in enumerate(questions)
            ]
        else:
            attempt = connection.execute(
                "SELECT answers, score, submitted_at FROM quiz_attempts WHERE quiz_id = %s AND student_id = %s",
                (id, account["id"]),
            ).fetchone()
            result["feedback"] = feedback(quiz, attempt)
    return result


@router.post("/submit-quiz")
def submit_quiz(request: Submission, account: Student):
    with connect() as connection:
        quiz = member_quiz(connection, request.quiz_id, account["id"])
        questions = quiz["questions"]
        if len(request.answers) != len(questions) or any(not 0 <= answer < 4 for answer in request.answers):
            raise HTTPException(422, "Choose one answer for every question before submitting.")
        score = sum(answer == question["correct_choice"] for answer, question in zip(request.answers, questions))
        attempt = connection.execute(
            """INSERT INTO quiz_attempts (quiz_id, student_id, answers, score) VALUES (%s, %s, %s, %s)
               ON CONFLICT (quiz_id, student_id) DO NOTHING RETURNING answers, score, submitted_at""",
            (request.quiz_id, account["id"], Jsonb(request.answers), score),
        ).fetchone()
        if attempt is None:
            attempt = connection.execute(
                "SELECT answers, score, submitted_at FROM quiz_attempts WHERE quiz_id = %s AND student_id = %s",
                (request.quiz_id, account["id"]),
            ).fetchone()
        return feedback(quiz, attempt)
