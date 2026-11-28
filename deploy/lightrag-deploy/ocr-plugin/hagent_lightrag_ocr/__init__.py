"""Import-cheap LightRAG parser registration."""
import os


def register():
    from lightrag.parser.registry import ParserSpec, register_parser

    register_parser(ParserSpec(
        engine_name="hagentocr",
        impl="hagent_lightrag_ocr.parser:OcrParser",
        suffixes=frozenset({"pdf", "png", "jpg", "jpeg", "tif", "tiff", "bmp", "webp"}),
        queue_group="hagentocr",
        concurrency=1,
        endpoint_configured=lambda: bool(os.getenv("MODELBEST_API_KEY", "").strip()),
        endpoint_requirement=lambda: "MODELBEST_API_KEY",
    ))
