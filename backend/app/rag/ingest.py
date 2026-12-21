"""Document ingestion: extract text with locators, chunk, embed, store."""

import csv
import hashlib
import io
import re
from dataclasses import dataclass

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.errors import AppError, Conflict
from app.models.ai import Document, DocumentChunk
from app.rag import llm

ALLOWED = {
    ".pdf": "application/pdf",
    ".txt": "text/plain",
    ".csv": "text/csv",
    ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
}
CHUNK_CHARS = 1100
OVERLAP = 180


@dataclass
class Segment:
    text: str
    page: int | None
    locator: str


def extract(filename: str, data: bytes) -> tuple[list[Segment], int | None]:
    ext = "." + filename.rsplit(".", 1)[-1].lower() if "." in filename else ""
    if ext not in ALLOWED:
        raise AppError(
            f"Unsupported file type {ext or '(none)'}. Use PDF, DOCX, TXT, CSV or XLSX.", code="unsupported_type"
        )
    if ext == ".pdf":
        if not data.startswith(b"%PDF"):
            raise AppError("This file does not look like a PDF.", code="invalid_file")
        from pypdf import PdfReader

        reader = PdfReader(io.BytesIO(data))
        segs = [Segment(p.extract_text() or "", i + 1, f"page {i + 1}") for i, p in enumerate(reader.pages)]
        return segs, len(reader.pages)
    if ext == ".docx":
        from docx import Document as Docx

        d = Docx(io.BytesIO(data))
        segs, heading = [], "start"
        buf: list[str] = []
        for p in d.paragraphs:
            if p.style is not None and p.style.name.lower().startswith("heading") and p.text.strip():
                if buf:
                    segs.append(Segment("\n".join(buf), None, f"section '{heading}'"))
                heading, buf = p.text.strip()[:60], [p.text]
            elif p.text.strip():
                buf.append(p.text)
        for t_i, table in enumerate(d.tables):
            rows = [" | ".join(c.text.strip() for c in r.cells) for r in table.rows]
            segs.append(Segment("\n".join(rows), None, f"table {t_i + 1}"))
        if buf:
            segs.append(Segment("\n".join(buf), None, f"section '{heading}'"))
        return segs, None
    if ext == ".xlsx":
        from openpyxl import load_workbook

        wb = load_workbook(io.BytesIO(data), read_only=True, data_only=True)
        segs = []
        for ws in wb.worksheets:
            rows = []
            for r_i, row in enumerate(ws.iter_rows(values_only=True), start=1):
                vals = ["" if v is None else str(v) for v in row]
                if any(vals):
                    rows.append(f"row {r_i}: " + " | ".join(vals))
            for i in range(0, len(rows), 40):
                segs.append(Segment("\n".join(rows[i : i + 40]), None, f"sheet '{ws.title}' rows {i + 1}-{i + 40}"))
        return segs, None
    text = data.decode("utf-8", errors="replace")
    if ext == ".csv":
        rows = list(csv.reader(io.StringIO(text)))
        header = rows[0] if rows else []
        segs = []
        for i in range(1, len(rows), 30):
            body = "\n".join(", ".join(f"{h}={v}" for h, v in zip(header, r, strict=False)) for r in rows[i : i + 30])
            segs.append(Segment(body, None, f"rows {i}-{i + 29}"))
        return segs, None
    return [Segment(text, None, "text")], None


_space = re.compile(r"[ \t]+")


def chunk(segments: list[Segment]) -> list[Segment]:
    out = []
    for seg in segments:
        t = _space.sub(" ", seg.text).strip()
        if not t:
            continue
        start = 0
        while start < len(t):
            end = min(len(t), start + CHUNK_CHARS)
            if end < len(t):  # prefer to break on a sentence or line boundary
                cut = max(t.rfind(". ", start, end), t.rfind("\n", start, end))
                if cut > start + CHUNK_CHARS // 2:
                    end = cut + 1
            out.append(Segment(t[start:end].strip(), seg.page, seg.locator))
            if end >= len(t):
                break
            start = max(end - OVERLAP, start + 1)
    return out


def ingest(db: Session, *, filename: str, data: bytes, title: str | None, user_id: int | None) -> Document:
    digest = hashlib.sha256(data).hexdigest()
    if existing := db.scalar(select(Document).where(Document.sha256 == digest)):
        raise Conflict(
            f"This file was already uploaded as '{existing.title}'.",
            details={"id": existing.id},
            code="duplicate_document",
        )
    ext = "." + filename.rsplit(".", 1)[-1].lower() if "." in filename else ""
    doc = Document(
        title=(title or filename)[:300],
        filename=filename[:300],
        content_type=ALLOWED.get(ext, "?"),
        size_bytes=len(data),
        sha256=digest,
        status="processing",
        uploaded_by=user_id,
    )
    db.add(doc)
    db.flush()
    try:
        segments, pages = extract(filename, data)
        chunks = chunk(segments)
        if not chunks:
            raise AppError("No readable text was found in this file (scanned PDFs need OCR first).", code="no_text")
        vectors, model = [], llm.embedding_model_name()
        for i in range(0, len(chunks), 32):
            vecs, model = llm.embed([c.text for c in chunks[i : i + 32]], model)
            vectors.extend(vecs)
        for idx, (c, v) in enumerate(zip(chunks, vectors, strict=True)):
            db.add(
                DocumentChunk(
                    document_id=doc.id,
                    chunk_index=idx,
                    page=c.page,
                    locator=c.locator,
                    content=c.text,
                    embedding=v,
                    embedding_model=model,
                )
            )
        doc.page_count, doc.chunk_count, doc.embedding_model, doc.status = pages, len(chunks), model, "ready"
    except AppError:
        db.rollback()
        raise
    except Exception as exc:
        doc.status, doc.error = "failed", str(exc)[:500]
    db.flush()
    return doc
