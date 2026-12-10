import math
import os
from collections.abc import Callable
from contextlib import closing
from io import BytesIO
from pathlib import PurePosixPath
import subprocess

from PIL import Image, ImageOps
import pypdfium2 as pdfium

from .library import BookError, PageText, Passage, build_passages, read_book_pages

IMAGE_PIXEL_LIMIT = 32_000_000
RENDER_PIXEL_LIMIT = 12_000_000


def recognize(image: Image.Image) -> str:
    oriented = ImageOps.exif_transpose(image)
    oriented.thumbnail((3400, 3400))
    if "A" in oriented.getbands() or "transparency" in oriented.info:
        rgba = oriented.convert("RGBA")
        background = Image.new("RGBA", rgba.size, "white")
        background.alpha_composite(rgba)
        oriented = background
    picture = BytesIO()
    oriented.convert("L").save(picture, format="PNG")
    try:
        result = subprocess.run(
            [os.getenv("TESSERACT_CMD", "tesseract"), "stdin", "stdout", "-l", "eng+tam", "--psm", "3"],
            input=picture.getvalue(), capture_output=True, check=True, timeout=75,
            env={**os.environ, "OMP_THREAD_LIMIT": "2"},
        )
    except FileNotFoundError as exc:
        raise BookError("The server needs Tesseract to read scans.") from exc
    except subprocess.TimeoutExpired as exc:
        raise BookError("A scanned page took too long to read. Try a smaller or clearer scan.") from exc
    except subprocess.CalledProcessError as exc:
        raise BookError("OCR could not read the scan. Check the image and the server's English and Tamil OCR packs.") from exc
    return result.stdout.decode("utf-8", errors="replace").strip()


def scan_image_file(data: bytes) -> str:
    try:
        with Image.open(BytesIO(data), formats=["PNG", "JPEG"]) as image:
            if image.width * image.height > IMAGE_PIXEL_LIMIT:
                raise BookError("The page image is too large. Resize it below 32 megapixels or upload a PDF.")
            if getattr(image, "n_frames", 1) != 1:
                raise BookError("Upload one JPG or PNG page, or combine multiple pages into a PDF.")
            return recognize(image)
    except (Image.DecompressionBombError, OSError) as exc:
        raise BookError("The page image could not be opened. Choose a valid JPG or PNG file.") from exc


def scan_pdf_pages(data: bytes, pages: list[PageText], progress: Callable[[int, int], None]) -> list[PageText]:
    result = []
    try:
        with pdfium.PdfDocument(data) as document:
            for index, page in enumerate(pages):
                text = page.text
                if page.needs_ocr:
                    with closing(document[index]) as image_page:
                        width, height = image_page.get_size()
                        if width <= 0 or height <= 0:
                            raise BookError(f"PDF page {page.page} has invalid dimensions.")
                        scale = min(220 / 72, math.sqrt(RENDER_PIXEL_LIMIT / (width * height)))
                        with closing(image_page.render(scale=scale, grayscale=True)) as bitmap:
                            with bitmap.to_pil() as image:
                                recognized = recognize(image)
                    if sum(char.isalnum() for char in recognized) >= 8:
                        text = recognized
                result.append(PageText(page.page, text))
                progress(index + 1, len(pages))
    except pdfium.PdfiumError as exc:
        raise BookError("The scanned PDF could not be rendered for OCR.") from exc
    return result


def extract_scanned_book(data: bytes, filename: str, progress: Callable[[int, int], None]) -> list[Passage]:
    if PurePosixPath(filename).suffix.lower() == ".pdf":
        pages = read_book_pages(data, filename)
        progress(0, len(pages))
        return build_passages(scan_pdf_pages(data, pages, progress))
    progress(0, 1)
    text = scan_image_file(data)
    progress(1, 1)
    return build_passages([PageText(1, text if sum(char.isalnum() for char in text) >= 8 else "")])
