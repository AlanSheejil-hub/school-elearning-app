from contextlib import asynccontextmanager
from datetime import datetime
from hashlib import sha256
from pathlib import Path
from typing import Annotated, Literal
from uuid import UUID
import logging

from dotenv import load_dotenv
from fastapi import Depends, FastAPI, File, Form, HTTPException, Response, UploadFile
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import JSONResponse
from psycopg import Error as DatabaseError
from pydantic import BaseModel, ConfigDict, Field, StringConstraints

from . import accounts, ai, classrooms, db, index_jobs, speech
from .library import BookError, MAX_UPLOAD, Source, build_passages, clean_filename, read_book_pages

load_dotenv(Path(__file__).resolve().parents[2] / ".env")
log = logging.getLogger(__name__)


@asynccontextmanager
async def lifespan(_app):
    await run_in_threadpool(db.initialize)
    await run_in_threadpool(accounts.initialize)
    await run_in_threadpool(index_jobs.initialize)
    stop_worker = index_jobs.start_worker()
    try:
        yield
    finally:
        stop_worker.set()


app = FastAPI(title="Lesson Studio API", lifespan=lifespan)
app.include_router(accounts.router)
app.include_router(classrooms.router)
teacher_only = [Depends(accounts.teacher)]

SUBJECTS = {
    "science": "Science",
    "mathematics": "Mathematics",
    "english": "English",
    "social-studies": "Social studies",
    "computer-science": "Computer science",
}
TOPIC = Annotated[str, StringConstraints(strip_whitespace=True, min_length=3, max_length=180)]
GRADE = Annotated[str, StringConstraints(pattern=r"^(General|Grade ([1-9]|1[0-2]))$")]


class Book(BaseModel):
    id: UUID
    subject: str
    title: str
    filename: str
    chunk_count: int
    created_at: datetime


class UploadResult(BaseModel):
    book: Book
    duplicate: bool


class QueuedUpload(BaseModel):
    job: index_jobs.IndexJob


class GenerationRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    subject: str
    book_id: UUID | None = None
    topic: TOPIC
    grade: GRADE = "Grade 7"
    format: Literal["quiz", "worksheet", "notes", "flashcards", "lesson_plan", "comparison", "question_paper", "mind_map", "concept_map"]
    difficulty: ai.Difficulty = "medium"


class GenerationResult(BaseModel):
    title: str
    sections: list[ai.Section]
    sources: list[Source]
    quiz_questions: list[ai.QuizQuestion] | None = None
    comparison: ai.ComparisonChart | None = None
    question_paper: ai.QuestionPaper | None = None
    mind_map: list[ai.MindMapBranch] | None = None
    concept_map: ai.ConceptChart | None = None


class TranslationRequest(BaseModel):
    title: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=500)]
    sections: list[ai.NoteText] = Field(min_length=1, max_length=30)


TUTOR_QUESTION = Annotated[str, StringConstraints(strip_whitespace=True, min_length=3, max_length=500)]


class TutorTurn(BaseModel):
    question: TUTOR_QUESTION
    answer: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=1400)]


class TutorRequest(BaseModel):
    subject: str
    book_id: UUID | None = None
    grade: GRADE = "Grade 7"
    question: TUTOR_QUESTION
    history: list[TutorTurn] = Field(default_factory=list, max_length=3)


class StudentTutorRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    classroom_id: UUID
    book_id: UUID
    question: TUTOR_QUESTION
    history: list[TutorTurn] = Field(default_factory=list, max_length=3)
    mode: Literal["explain", "hint", "check"] = "explain"
    language: speech.SpeechLanguage = "en"


class TutorResult(BaseModel):
    answer: str
    sources: list[Source]


@app.exception_handler(DatabaseError)
async def database_error(_request, exc):
    log.error("Database request failed", exc_info=exc)
    return JSONResponse(status_code=503, content={"detail": "The book library is temporarily unavailable."})


def subject_name(subject: str) -> str:
    if subject not in SUBJECTS:
        raise HTTPException(422, "Select a supported subject.")
    return SUBJECTS[subject]


@app.get("/api/library")
def library(account: Annotated[dict, Depends(accounts.teacher)]):
    configuration_error = ai.configuration_error()
    profile = ai.embedding_profile()
    jobs = index_jobs.list_jobs(account["id"], profile)
    return {
        "subjects": [{"id": key, "name": name} for key, name in SUBJECTS.items()],
        "books": db.list_books(profile),
        "index_jobs": jobs,
        "tutor_sharing": classrooms.tutor_catalog(account["id"], profile),
        "ai_configured": configuration_error is None,
        "ai_configuration_error": configuration_error,
    }


@app.post("/api/books", response_model=UploadResult | QueuedUpload)
def upload_book(
    response: Response,
    account: Annotated[dict, Depends(accounts.teacher)],
    subject: Annotated[str, Form()],
    file: Annotated[UploadFile, File()],
    title: Annotated[str, Form(max_length=140)] = "",
):
    subject_name(subject)
    filename = clean_filename(file.filename or "")
    data = file.file.read(MAX_UPLOAD + 1)
    if len(data) > MAX_UPLOAD:
        raise HTTPException(413, "Upload a book up to 20 MB.")
    if not data:
        raise HTTPException(422, "Choose a file containing readable text.")
    file_hash = sha256(data).hexdigest()
    profile = ai.embedding_profile()
    existing = db.find_book(subject, file_hash, profile)
    if existing:
        return UploadResult(book=existing, duplicate=True)
    book_title = title.strip() or Path(filename).stem[:140]
    try:
        pages = read_book_pages(data, filename)
        if any(page.needs_ocr for page in pages):
            if error := ai.configuration_error():
                raise HTTPException(503, error)
            job = index_jobs.queue_book(account["id"], book_title, filename, subject, file_hash, profile, data, len(pages))
            response.status_code = 202
            return QueuedUpload(job=job)
        passages = build_passages(pages)
    except BookError as exc:
        raise HTTPException(422, str(exc)) from exc
    embeddings = ai.embed([passage.text for passage in passages])
    book, duplicate = db.save_book(
        subject, book_title, filename, file_hash, profile, passages, embeddings,
    )
    return UploadResult(book=book, duplicate=duplicate)


def retrieve_sources(subject: str, book_id: UUID | None, query: str) -> list[Source]:
    [embedding] = ai.embed([f"{subject_name(subject)}: {query}"], query=True)
    matches = db.search(subject, book_id, ai.embedding_profile(), embedding)
    if not matches:
        raise HTTPException(422, "There are no indexed passages for this selection. Choose another book or upload one.")
    return [
        Source(
            id=index, book_id=match["book_id"], title=match["title"],
            page=match["page"], passage=match["ordinal"] + 1, text=match["content"],
        )
        for index, match in enumerate(matches, 1)
    ]


@app.post("/api/generate", response_model=GenerationResult, dependencies=teacher_only)
def generate_material(request: GenerationRequest):
    sources = retrieve_sources(request.subject, request.book_id, request.topic)
    draft = ai.generate(
        subject_name(request.subject), request.topic, request.grade, request.format,
        [source.model_dump(mode="json", exclude={"book_id"}) for source in sources],
        difficulty=request.difficulty,
    )
    cited_ids = {source_id for section in draft.sections for source_id in section.source_ids}
    return GenerationResult(
        title=draft.title, sections=draft.sections,
        sources=[source for source in sources if source.id in cited_ids],
        quiz_questions=draft.quiz_questions,
        comparison=draft.comparison,
        question_paper=draft.question_paper,
        mind_map=draft.mind_map,
        concept_map=draft.concept_map,
    )


@app.post("/api/translate", response_model=ai.TranslatedNotes, dependencies=teacher_only)
def translate_material(request: TranslationRequest):
    if sum(len(section.heading) + len(section.text) for section in request.sections) > 20000:
        raise HTTPException(422, "The note is too long to translate in one request.")
    if any(not section.heading.strip() or not section.text.strip() for section in request.sections):
        raise HTTPException(422, "Each note section needs a heading and content.")
    return ai.translate_notes(request.title, request.sections)


@app.post("/api/tutor", response_model=TutorResult, dependencies=teacher_only)
def ask_tutor(request: TutorRequest):
    return tutor_answer(request.subject, request.book_id, request.grade, request.question, request.history)


def tutor_answer(
    subject: str, book_id: UUID | None, grade: str, question: str, history: list[TutorTurn],
    *, mode: str | None = None, language: Literal["en", "ta"] = "en",
) -> TutorResult:
    recent_questions = [turn.question for turn in history[-2:]]
    query = "\n".join([*recent_questions, question])
    sources = retrieve_sources(subject, book_id, query)
    reply = ai.answer_question(
        question, subject_name(subject), grade,
        [entry.model_dump() for entry in history],
        [source.model_dump(mode="json", exclude={"book_id"}) for source in sources],
        mode=mode, language=language,
    )
    return TutorResult(answer=reply.answer, sources=[source for source in sources if source.id in reply.source_ids])


@app.get("/api/student-tutor")
def student_tutor_catalog(account: Annotated[dict, Depends(accounts.student)]):
    error = ai.configuration_error()
    return {**classrooms.tutor_catalog(account["id"], ai.embedding_profile()), "service_error": error}


@app.post("/api/student-tutor", response_model=TutorResult)
def ask_student_tutor(request: StudentTutorRequest, account: Annotated[dict, Depends(accounts.student)]):
    profile = ai.embedding_profile()
    context = classrooms.tutor_book_context(account["id"], request.classroom_id, request.book_id, profile)
    answer = tutor_answer(
        context["subject"], request.book_id, context["grade"], request.question, request.history,
        mode=request.mode, language="ta" if request.language == "ta" else "en",
    )
    classrooms.tutor_book_context(account["id"], request.classroom_id, request.book_id, profile)
    return answer


@app.post("/api/transcribe", dependencies=teacher_only)
def transcribe_audio(file: Annotated[UploadFile, File()]):
    return read_recording(file)


@app.post("/api/student-transcribe")
def transcribe_student_audio(
    classroom_id: Annotated[UUID, Form()],
    book_id: Annotated[UUID, Form()],
    file: Annotated[UploadFile, File()],
    account: Annotated[dict, Depends(accounts.student)],
    language: Annotated[speech.SpeechLanguage, Form()] = "en",
):
    classrooms.tutor_book_context(account["id"], classroom_id, book_id, ai.embedding_profile())
    return read_recording(file, language)


def read_recording(file: UploadFile, language: speech.SpeechLanguage = "en"):
    data = file.file.read(speech.MAX_AUDIO_BYTES + 1)
    if len(data) > speech.MAX_AUDIO_BYTES:
        raise HTTPException(413, "Record a question of 30 seconds or less.")
    if not data:
        raise HTTPException(422, "No audio was recorded.")
    return {"text": speech.transcribe(data, language)}
