"""Native upload adapter for the same MAP OCR protocol as ModelBestDocumentClient.

This reuses the provider/model, not h-agent's session-bound Java workflow or Jev
review. A failed/incomplete page must fail the document instead of silently
indexing only the pages that happened to succeed.
"""
import asyncio
import hashlib
import io
import json
import os
import tempfile
import time
from pathlib import Path

import httpx
from PIL import Image, ImageOps
from pypdf import PdfReader
from lightrag.constants import FULL_DOCS_FORMAT_RAW
from lightrag.parser.base import BaseParser, ParseResult


class ModelBestOcr:
    def __init__(self, *, client=None):
        self.base = os.getenv("CHAT_DOCUMENTS_MODELBEST_BASE_URL", "https://api.modelbest.cn/v1").rstrip("/")
        if not self.base.startswith("https://"):
            raise ValueError("ModelBest OCR requires HTTPS")
        self.model = os.getenv("CHAT_DOCUMENTS_OCR_MODEL", "MiniCPM-OCR-1.0")
        self.key = os.environ["MODELBEST_API_KEY"]
        self.client = client

    async def recognize(self, png, cache_dir):
        # No credentials in the key; the cache binds bytes, provider and model.
        digest = hashlib.sha256(self.base.encode() + self.model.encode() + png).hexdigest()
        cache = cache_dir / (digest + ".json")
        if cache.exists():
            text = json.loads(cache.read_text()).get("text", "")
            if text.strip():
                return text
        deadline = time.monotonic() + int(os.getenv("HAGENT_OCR_TIMEOUT", "600"))
        async with httpx.AsyncClient(timeout=60) if self.client is None else _Borrow(self.client) as client:
            headers = {"Authorization": "Bearer " + self.key}
            async def request(method, route, **kwargs):
                # Deliberately omit response bodies/headers from errors: OCR data is private.
                if time.monotonic() >= deadline:
                    raise TimeoutError("ModelBest OCR page deadline exceeded")
                response = await client.request(method, self.base + route, headers=headers, **kwargs)
                if response.status_code >= 400:
                    raise RuntimeError(f"ModelBest OCR {route.split('/')[1]} HTTP {response.status_code}")
                return response.json()
            uploaded = await request("POST", "/files", files={"file": ("page.png", png, "image/png")})
            file_id = uploaded.get("id") or uploaded.get("file_id")
            if not file_id:
                raise ValueError("ModelBest OCR upload returned no file ID")
            job = await request("POST", "/document-parse/jobs", json={
                "file_id": file_id, "model": self.model, "upright": False, "recognize_seal": True,
            })
            job_id = job.get("id", "")
            if not job_id or not all(c.isalnum() or c in "_-" for c in job_id):
                raise ValueError("ModelBest OCR returned an invalid job ID")
            while True:
                result = await request("GET", "/document-parse/jobs/" + job_id)
                if result.get("status") in {"Running", "Pending", "Queued"}:
                    await asyncio.sleep(2)
                    continue
                if result.get("status") != "Success":
                    raise RuntimeError("ModelBest OCR job failed")
                text = checked_text(result)
                break
        # Successful page cache makes graph-stage retry free of repeated OCR calls.
        cache_dir.mkdir(parents=True, exist_ok=True)
        fd, temporary = tempfile.mkstemp(dir=cache_dir)
        try:
            with os.fdopen(fd, "w") as f:
                json.dump({"text": text, "model": self.model}, f, ensure_ascii=False)
            os.replace(temporary, cache)
        finally:
            Path(temporary).unlink(missing_ok=True)
        return text


class _Borrow:
    def __init__(self, client): self.client = client
    async def __aenter__(self): return self.client
    async def __aexit__(self, *_): pass


def checked_text(result):
    pages = result.get("pages", [])
    if result.get("pages_done") != 1 or result.get("pages_total") != 1 or len(pages) != 1:
        raise ValueError("ModelBest OCR returned incomplete page coverage")
    texts = []
    for block in pages[0].get("ocr", {}).get("blocks", []):
        text = block.get("content", "").strip()
        if block.get("label") in {"image", "picture", "figure", "header_image", "footer_image"} and not text:
            continue
        if block.get("status") != "ok" or not text:
            raise ValueError("ModelBest OCR returned an unreadable block")
        texts.append(text)
    if not texts:
        raise ValueError("ModelBest OCR returned no usable text")
    return "\n\n".join(texts)


def png_bytes(image):
    output = io.BytesIO()
    ImageOps.exif_transpose(image).convert("RGB").save(output, format="PNG")
    return output.getvalue()


def render_pdf(source, number):
    import pypdfium2 as pdfium
    document = pdfium.PdfDocument(str(source), password=os.getenv("PDF_DECRYPT_PASSWORD") or None)
    try:
        page = document[number]
        try:
            bitmap = page.render(scale=2)  # 144 DPI, before uploading a single page.
            try:
                return png_bytes(bitmap.to_pil())
            finally:
                bitmap.close()
        finally:
            page.close()
    finally:
        document.close()


class OcrParser(BaseParser):
    engine_name = "hagentocr"

    async def parse(self, ctx):
        source = ctx.resolve(self.engine_name).source_path
        if source.stat().st_size > 50 * 1024 * 1024:
            raise ValueError("OCR file exceeds 50 MiB")
        cache_dir = Path(os.getenv("WORKING_DIR", "/app/data/rag_storage")) / "ocr_cache"
        ocr = ModelBestOcr()
        texts = []
        ocr_pages = []
        if source.suffix.lower() == ".pdf":
            reader = await asyncio.to_thread(PdfReader, str(source), password=os.getenv("PDF_DECRYPT_PASSWORD") or None)
            if len(reader.pages) > 200:
                raise ValueError("OCR document exceeds 200 pages")
            for index, page in enumerate(reader.pages):
                # A text header must not hide a scanned body: pages containing images
                # are OCRed even when a small text layer exists.
                text, has_images = await asyncio.to_thread(lambda: (page.extract_text() or "", bool(page.images)))
                if len(text.strip()) < 40 or has_images:
                    png = await asyncio.to_thread(render_pdf, source, index)
                    text = await ocr.recognize(png, cache_dir)
                    ocr_pages.append(index + 1)
                texts.append(f"[第 {index + 1} 页]\n{text.strip()}")
        else:
            with Image.open(source) as image:
                count = getattr(image, "n_frames", 1)
                if count > 200:
                    raise ValueError("OCR image exceeds 200 frames")
                for index in range(count):
                    image.seek(index)
                    png = await asyncio.to_thread(png_bytes, image.copy())
                    text = await ocr.recognize(png, cache_dir)
                    texts.append(f"[第 {index + 1} 页]\n{text}")
                    ocr_pages.append(index + 1)
        text = "\n\n".join(texts)
        if not text.strip() or len(text) > 2_000_000:
            raise ValueError("OCR document is empty or exceeds 2 million characters")
        await ctx.rag._persist_parsed_full_docs(ctx.doc_id, {
            "content": text, "file_path": ctx.file_path, "parse_format": FULL_DOCS_FORMAT_RAW,
            "parse_engine": self.engine_name, "update_time": int(time.time()),
        })
        await ctx.archive_source(str(source))
        return ParseResult(doc_id=ctx.doc_id, file_path=ctx.file_path,
            parse_format=FULL_DOCS_FORMAT_RAW, content=text, parse_engine=self.engine_name,
            parse_warnings={"ocr_provider": "ModelBest", "ocr_pages": ocr_pages, "jev_reviewed": False})
