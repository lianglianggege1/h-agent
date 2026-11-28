import asyncio
import json
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import AsyncMock, patch
from types import SimpleNamespace

import httpx
from hagent_lightrag_ocr.parser import ModelBestOcr, OcrParser, checked_text, render_pdf


def result(text="扫描识别正文"):
    return {"status": "Success", "pages_done": 1, "pages_total": 1,
            "pages": [{"ocr": {"blocks": [{"status": "ok", "label": "text", "content": text}]}}]}


class CoverageTests(unittest.TestCase):
    def test_real_pdf_rendering_produces_png(self):
        from pypdf import PdfWriter
        from PIL import Image
        import io
        with tempfile.TemporaryDirectory() as directory:
            source = Path(directory)/"page.pdf"
            writer = PdfWriter(); writer.add_blank_page(width=72, height=144)
            with source.open("wb") as f: writer.write(f)
            image = Image.open(io.BytesIO(render_pdf(source, 0)))
            self.assertEqual(image.size, (144, 288))

    def test_partial_or_unreadable_pages_never_become_indexable_text(self):
        for value in [dict(result(), pages_done=0), dict(result(), pages_total=2), result("")]:
            with self.subTest(value=value), self.assertRaises(ValueError):
                checked_text(value)
        value = result()
        value["pages"][0]["ocr"]["blocks"][0]["status"] = "failed"
        with self.assertRaises(ValueError): checked_text(value)


class ProviderTests(unittest.IsolatedAsyncioTestCase):
    @patch.dict(os.environ, {"MODELBEST_API_KEY": "private-test-key"})
    async def test_provider_protocol_and_success_cache(self):
        calls = []
        def handler(request):
            calls.append(request)
            self.assertEqual(request.headers["Authorization"], "Bearer private-test-key")
            if request.url.path.endswith("/files"):
                self.assertIn(b"page.png", request.content)
                return httpx.Response(200, json={"id": "file-1"})
            if request.method == "POST":
                body = json.loads(request.content)
                self.assertEqual(body["model"], "MiniCPM-OCR-1.0")
                self.assertEqual(body["upright"], False)
                return httpx.Response(200, json={"id": "job-1"})
            return httpx.Response(200, json=result())
        async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
            with tempfile.TemporaryDirectory() as directory:
                provider = ModelBestOcr(client=client)
                for _ in range(2):
                    self.assertEqual(await provider.recognize(b"png", Path(directory)), "扫描识别正文")
                self.assertEqual(len(calls), 3)
                self.assertNotIn("private-test-key", "".join(p.read_text() for p in Path(directory).iterdir()))

    @patch.dict(os.environ, {"MODELBEST_API_KEY": "private-test-key"})
    async def test_failed_provider_is_not_cached_or_leaked(self):
        async with httpx.AsyncClient(transport=httpx.MockTransport(
            lambda request: httpx.Response(503, text="private-test-key private OCR text")
        )) as client:
            with tempfile.TemporaryDirectory() as directory:
                with self.assertRaises(RuntimeError) as raised:
                    await ModelBestOcr(client=client).recognize(b"png", Path(directory))
                self.assertNotIn("private-test-key", str(raised.exception))
                self.assertEqual(list(Path(directory).iterdir()), [])


class ParserTests(unittest.IsolatedAsyncioTestCase):
    @patch.dict(os.environ, {"MODELBEST_API_KEY": "test"})
    async def test_mixed_pdf_keeps_native_page_and_ocrs_image_body(self):
        pages = [SimpleNamespace(extract_text=lambda: "正常文字正文" * 20, images=[]),
                 SimpleNamespace(extract_text=lambda: "一个页眉", images=[object()])]
        with tempfile.TemporaryDirectory() as directory:
            source = Path(directory)/"scan.pdf"; source.touch()
            ctx = SimpleNamespace(doc_id="doc-1", file_path="scan.pdf",
                resolve=lambda engine: SimpleNamespace(source_path=source),
                rag=SimpleNamespace(_persist_parsed_full_docs=AsyncMock()), archive_source=AsyncMock())
            with patch("hagent_lightrag_ocr.parser.PdfReader", return_value=SimpleNamespace(pages=pages)), \
                 patch("hagent_lightrag_ocr.parser.render_pdf", return_value=b"png"), \
                 patch.object(ModelBestOcr, "recognize", new=AsyncMock(return_value="扫描正文")) as recognize:
                parsed = await OcrParser().parse(ctx)
            self.assertIn("正常文字正文", parsed.content)
            self.assertIn("[第 2 页]\n扫描正文", parsed.content)
            self.assertNotIn("一个页眉", parsed.content)
            self.assertEqual(parsed.parse_warnings["ocr_pages"], [2])
            self.assertEqual(recognize.await_count, 1)
            ctx.rag._persist_parsed_full_docs.assert_awaited_once()
            ctx.archive_source.assert_awaited_once()

    @patch.dict(os.environ, {"MODELBEST_API_KEY": "test"})
    async def test_failed_scan_does_not_persist_partial_document_or_archive_original(self):
        pages = [SimpleNamespace(extract_text=lambda: "文字正文" * 20, images=[]),
                 SimpleNamespace(extract_text=lambda: "", images=[object()])]
        with tempfile.TemporaryDirectory() as directory:
            source = Path(directory)/"scan.pdf"; source.touch()
            ctx = SimpleNamespace(doc_id="doc-1", file_path="scan.pdf",
                resolve=lambda engine: SimpleNamespace(source_path=source),
                rag=SimpleNamespace(_persist_parsed_full_docs=AsyncMock()), archive_source=AsyncMock())
            with patch("hagent_lightrag_ocr.parser.PdfReader", return_value=SimpleNamespace(pages=pages)), \
                 patch("hagent_lightrag_ocr.parser.render_pdf", return_value=b"png"), \
                 patch.object(ModelBestOcr, "recognize", new=AsyncMock(side_effect=RuntimeError("OCR unavailable"))):
                with self.assertRaises(RuntimeError): await OcrParser().parse(ctx)
            ctx.rag._persist_parsed_full_docs.assert_not_awaited()
            ctx.archive_source.assert_not_awaited()
            self.assertTrue(source.exists())

if __name__ == "__main__": unittest.main()
