from contextlib import asynccontextmanager
from datetime import datetime
from hashlib import sha256
from pathlib import Path
from typing import Annotated, Literal
from urllib.parse import quote
from uuid import UUID
import logging

from dotenv import load_dotenv
from fastapi import Depends, FastAPI, File, Form, HTTPException, Query, Response, UploadFile
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import JSONResponse
from psycopg import Error as DatabaseError
from pydantic import BaseModel, ConfigDict, Field, StringConstraints

from . import accounts, ai, classrooms, db, index_jobs, simulations, speech
from .library import BookError, MAX_CHUNKS, MAX_UPLOAD, Source, build_passages, clean_filename, read_book_pages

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
BOOK_MEDIA_TYPES = {
    ".pdf": "application/pdf",
    ".txt": "text/plain",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".png": "image/png",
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
    grades: list[str]
    has_original: bool


class BookGradeRequest(BaseModel):
    book_id: UUID
    grade: GRADE


class BookPassage(BaseModel):
    passage: int
    page: int | None
    text: str


class BookPassageBatch(BaseModel):
    passages: list[BookPassage]
    total: int
    limit: int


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
    match_book_grade: bool = False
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


class CoachSpeechRequest(BaseModel):
    classroom_id: UUID
    book_id: UUID
    text: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=1400)]


class StudentSimulationRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    classroom_id: UUID
    book_id: UUID
    topic: TUTOR_QUESTION
    previous_scene: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)] | None = None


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


@app.get("/api/book-passages", response_model=BookPassageBatch, dependencies=teacher_only)
def book_passages(book_id: UUID, offset: Annotated[int, Query(ge=0, lt=MAX_CHUNKS)] = 0):
    limit = 8
    rows = db.read_book_passages(book_id, ai.embedding_profile(), offset, limit)
    if not rows:
        raise HTTPException(404, "No indexed passages were found for this book at this position.")
    return BookPassageBatch(
        passages=[BookPassage.model_validate(row) for row in rows],
        total=rows[0]["chunk_count"],
        limit=limit,
    )


@app.get("/api/book-file", response_class=Response, dependencies=teacher_only)
def book_file(book_id: UUID):
    original = db.read_book_file(book_id, ai.embedding_profile())
    if original is None:
        raise HTTPException(404, "The original file is unavailable for this book.")
    filename = original["filename"]
    return Response(original["file_data"], media_type=BOOK_MEDIA_TYPES[Path(filename).suffix.lower()], headers={
        "Content-Disposition": f"inline; filename*=UTF-8''{quote(filename, safe='')}",
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
        "Cross-Origin-Resource-Policy": "same-origin",
    })


@app.post("/api/books", response_model=UploadResult | QueuedUpload)
def upload_book(
    response: Response,
    account: Annotated[dict, Depends(accounts.teacher)],
    subject: Annotated[str, Form()],
    file: Annotated[UploadFile, File()],
    title: Annotated[str, Form(max_length=140)] = "",
    grade: Annotated[GRADE | None, Form()] = None,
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
    existing = db.find_book(subject, file_hash, profile, grade=grade, original=data)
    if existing:
        return UploadResult(book=existing, duplicate=True)
    book_title = title.strip() or Path(filename).stem[:140]
    try:
        pages = read_book_pages(data, filename)
        if any(page.needs_ocr for page in pages):
            if error := ai.configuration_error():
                raise HTTPException(503, error)
            job = index_jobs.queue_book(
                account["id"], book_title, filename, subject, file_hash, profile, data, len(pages), grade=grade,
            )
            response.status_code = 202
            return QueuedUpload(job=job)
        passages = build_passages(pages)
    except BookError as exc:
        raise HTTPException(422, str(exc)) from exc
    embeddings = ai.embed([passage.text for passage in passages])
    book, duplicate = db.save_book(
        subject, book_title, filename, file_hash, profile, passages, embeddings, grade=grade, original=data,
    )
    return UploadResult(book=book, duplicate=duplicate)


@app.post("/api/book-grade", response_model=Book, dependencies=teacher_only)
def assign_book_grade(request: BookGradeRequest):
    book = db.assign_book_grade(request.book_id, ai.embedding_profile(), request.grade)
    if book is None:
        raise HTTPException(404, "This indexed book could not be found.")
    return book


def retrieve_sources(subject: str, book_id: UUID | None, query: str, *, grade: str | None = None) -> list[Source]:
    [embedding] = ai.embed([f"{subject_name(subject)}: {query}"], query=True)
    matches = db.search(subject, book_id, ai.embedding_profile(), embedding, grade=grade)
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
    sources = retrieve_sources(
        request.subject, request.book_id, request.topic, grade=request.grade if request.match_book_grade else None,
    )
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


@app.post("/api/student-simulation", response_model=simulations.SimulationLesson)
def student_simulation(request: StudentSimulationRequest, account: Annotated[dict, Depends(accounts.student)]):
    profile = ai.embedding_profile()
    access = (account["id"], request.classroom_id, request.book_id, profile)
    context = classrooms.tutor_book_context(*access)
    subject = subject_name(context["subject"])
    query = simulations.evolution_search(subject, request.topic)
    if query is None:
        query = request.topic
    if query == request.topic and request.previous_scene:
        query = f"{query}\nCurrent scene: {request.previous_scene}"
    sources = retrieve_sources(context["subject"], request.book_id, query)
    lesson = simulations.build_simulation(
        request.classroom_id, request.book_id, request.topic, subject, context["grade"], sources,
        previous_scene=request.previous_scene,
    )
    classrooms.tutor_book_context(*access)
    return lesson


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
    allow_silence: Annotated[bool, Form()] = False,
):
    classrooms.tutor_book_context(account["id"], classroom_id, book_id, ai.embedding_profile())
    return read_recording(file, language, allow_silence=allow_silence)


@app.post("/api/student-coach-wake")
def wake_student_coach(
    classroom_id: Annotated[UUID, Form()],
    book_id: Annotated[UUID, Form()],
    file: Annotated[UploadFile, File()],
    account: Annotated[dict, Depends(accounts.student)],
):
    classrooms.tutor_book_context(account["id"], classroom_id, book_id, ai.embedding_profile())
    return speech.coach_wake(read_audio(file))


@app.post("/api/student-coach-speech", response_class=Response)
def student_coach_speech(request: CoachSpeechRequest, account: Annotated[dict, Depends(accounts.student)]):
    classrooms.tutor_book_context(account["id"], request.classroom_id, request.book_id, ai.embedding_profile())
    return Response(speech.synthesize_coach_answer(request.text), media_type="audio/wav", headers={"Cache-Control": "no-store"})


def read_audio(file: UploadFile) -> bytes:
    data = file.file.read(speech.MAX_AUDIO_BYTES + 1)
    if len(data) > speech.MAX_AUDIO_BYTES:
        raise HTTPException(413, "Record a question of 30 seconds or less.")
    if not data:
        raise HTTPException(422, "No audio was recorded.")
    return data


def read_recording(file: UploadFile, language: speech.SpeechLanguage = "en", *, allow_silence: bool = False):
    return {"text": speech.transcribe(read_audio(file), language, allow_silence=allow_silence)}
