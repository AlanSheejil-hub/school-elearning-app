from dataclasses import dataclass
from uuid import UUID
from pydantic import BaseModel
from io import BytesIO
from pathlib import PurePosixPath
import re

from pypdf import PdfReader
from pypdf.errors import PyPdfError

MAX_UPLOAD = 20 * 1024 * 1024
MAX_PAGES = 400
MAX_CHUNKS = 1000
IMAGE_EXTENSIONS = {".png", ".jpg", ".jpeg"}
CHUNK_SIZE = 1400
OVERLAP = 220


class Source(BaseModel):
    id: int
    book_id: UUID
    title: str
    page: int | None
    passage: int
    text: str
class BookError(ValueError):
    pass


@dataclass(frozen=True)
class Passage:
    page: int | None
    text: str


@dataclass(frozen=True)
class PageText:
    page: int | None
    text: str
    needs_ocr: bool = False


def clean_filename(name: str) -> str:
    return PurePosixPath(name.replace("\\", "/")).name[:255]


def split_text(text: str):
    text = re.sub(r"\s+", " ", text.replace("\x00", "")).strip()
    start = 0
    while start < len(text):
        end = min(start + CHUNK_SIZE, len(text))
        if end < len(text):
            boundary = text.rfind(" ", start + CHUNK_SIZE // 2, end)
            if boundary > start:
                end = boundary
        yield text[start:end].strip()
        if end == len(text):
            break
        start = end - OVERLAP
        boundary = text.find(" ", start, min(start + 60, end))
        if boundary != -1:
            start = boundary + 1


def read_book_pages(data: bytes, filename: str) -> list[PageText]:
    extension = PurePosixPath(filename).suffix.lower()
    if extension == ".txt":
        try:
            return [PageText(None, data.decode("utf-8-sig"))]
        except UnicodeDecodeError as exc:
            raise BookError("Save the text file as UTF-8 and upload it again.") from exc
    if extension in IMAGE_EXTENSIONS:
        return [PageText(1, "", needs_ocr=True)]
    if extension != ".pdf":
        raise BookError("Choose a PDF, JPG, PNG, or UTF-8 text file.")

    try:
        pdf = PdfReader(BytesIO(data))
        if pdf.is_encrypted:
            raise BookError("Upload an unlocked PDF.")
        if len(pdf.pages) > MAX_PAGES:
            raise BookError(f"Upload a PDF with {MAX_PAGES} pages or fewer.")
        pages = []
        for number, page in enumerate(pdf.pages, 1):
            text = page.extract_text() or ""
            letter_count = sum(char.isalpha() for char in text)
            needs_ocr = not text.strip() or (letter_count < 60 and len(page.images) > 0)
            pages.append(PageText(number, text, needs_ocr=needs_ocr))
        return pages
    except BookError:
        raise
    except (PyPdfError, ValueError, OSError, RecursionError) as exc:
        raise BookError("This PDF could not be read.") from exc


def build_passages(pages: list[PageText]) -> list[Passage]:
    passages = []
    for page in pages:
        for chunk in split_text(page.text):
            passages.append(Passage(page.page, chunk))
            if len(passages) > MAX_CHUNKS:
                raise BookError("This book contains too much text. Upload a few chapters at a time.")
    if not passages:
        raise BookError("No readable text was found. Try a sharper scan or upload a text-based file.")
    return passages
