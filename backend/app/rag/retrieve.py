"""Hybrid retrieval (pgvector cosine + Postgres full text, fused by reciprocal rank) and grounded answers."""

import re

from sqlalchemy import select, text
from sqlalchemy.orm import Session

from app.models.ai import DocumentChunk
from app.rag import llm

RRF_K = 60
MIN_VECTOR_SIM = {"lexical-hash-v1": 0.08}  # below this a lexical match is noise
DEFAULT_MIN_SIM = 0.45


def _vec_literal(v: list[float]) -> str:
    return "[" + ",".join(f"{x:.6f}" for x in v) + "]"


def search(db: Session, query: str, *, k: int = 6, document_ids: list[int] | None = None) -> list[dict]:
    models = db.scalars(select(DocumentChunk.embedding_model).distinct()).all()
    ranked: dict[int, dict] = {}

    for model in models:
        try:
            [qv], _ = llm.embed([query], model)
        except RuntimeError:
            continue
        rows = db.execute(
            text("""
            SELECT c.id, 1 - (c.embedding <=> CAST(:qv AS vector)) AS sim
            FROM document_chunks c JOIN documents d ON d.id = c.document_id
            WHERE c.embedding_model = :model AND d.status = 'ready'
              AND (CAST(:docs AS int[]) IS NULL OR c.document_id = ANY(CAST(:docs AS int[])))
            ORDER BY c.embedding <=> CAST(:qv AS vector) LIMIT 30
        """),
            {"qv": _vec_literal(qv), "model": model, "docs": document_ids},
        ).all()
        floor = MIN_VECTOR_SIM.get(model, DEFAULT_MIN_SIM)
        for rank, r in enumerate([r for r in rows if r.sim >= floor]):
            e = ranked.setdefault(r.id, {"score": 0.0, "vector_sim": None, "text_rank": None})
            e["score"] += 1 / (RRF_K + rank + 1)
            e["vector_sim"] = round(float(r.sim), 4)

    rows = db.execute(
        text("""
        SELECT c.id, ts_rank_cd(c.tsv, q) AS tr
        FROM document_chunks c JOIN documents d ON d.id = c.document_id,
             websearch_to_tsquery('english', :q) q
        WHERE c.tsv @@ q AND d.status = 'ready'
          AND (CAST(:docs AS int[]) IS NULL OR c.document_id = ANY(CAST(:docs AS int[])))
        ORDER BY tr DESC LIMIT 30
    """),
        {"q": query, "docs": document_ids},
    ).all()
    for rank, r in enumerate(rows):
        e = ranked.setdefault(r.id, {"score": 0.0, "vector_sim": None, "text_rank": None})
        e["score"] += 1 / (RRF_K + rank + 1)
        e["text_rank"] = round(float(r.tr), 4)

    top = sorted(ranked.items(), key=lambda kv: kv[1]["score"], reverse=True)[:k]
    if not top:
        return []
    chunks = {c.id: c for c in db.scalars(select(DocumentChunk).where(DocumentChunk.id.in_([i for i, _ in top])))}
    titles = dict(
        db.execute(
            text("SELECT id, title FROM documents WHERE id = ANY(:ids)"),
            {"ids": list({c.document_id for c in chunks.values()})},
        ).all()
    )
    out = []
    for cid, meta in top:
        c = chunks[cid]
        out.append(
            {
                "chunk_id": c.id,
                "document_id": c.document_id,
                "document_title": titles.get(c.document_id),
                "locator": c.locator,
                "page": c.page,
                "content": c.content,
                "embedding_model": c.embedding_model,
                **meta,
                "score": round(meta["score"], 5),
            }
        )
    return out


SYSTEM = (
    "You answer questions about business research documents. Use ONLY the numbered context passages. "
    "Cite every claim with its passage number in square brackets, like [2]. If the passages do not contain "
    "the answer, say exactly: 'The uploaded documents do not contain this information.' Never invent figures."
)
_sentence = re.compile(r"(?<=[.!?])\s+")
_word = re.compile(r"[a-z0-9]{3,}")
STOP = {
    "the",
    "and",
    "for",
    "are",
    "what",
    "which",
    "this",
    "that",
    "with",
    "from",
    "these",
    "those",
    "have",
    "has",
    "was",
    "were",
    "their",
    "there",
    "into",
    "about",
    "does",
    "how",
    "who",
    "why",
    "when",
}


def _extractive(question: str, passages: list[dict]) -> str:
    terms = {w for w in _word.findall(question.lower()) if w not in STOP}
    scored = []
    for i, p in enumerate(passages, start=1):
        for s in _sentence.split(p["content"]):
            words = set(_word.findall(s.lower()))
            overlap = len(terms & words)
            if overlap and 25 <= len(s) <= 400:
                scored.append((overlap, -i, s.strip(), i))
    if not scored:
        return ""
    scored.sort(reverse=True)
    picked, seen = [], set()
    for _, _, s, i in scored:
        if s not in seen:
            picked.append(f"{s} [{i}]")
            seen.add(s)
        if len(picked) == 4:
            break
    return "Most relevant passages from your documents:\n\n" + "\n".join(f"- {p}" for p in picked)


def answer(db: Session, question: str, *, document_ids: list[int] | None = None) -> dict:
    passages = search(db, question, k=6, document_ids=document_ids)
    if not passages:
        return {
            "answer": "The uploaded documents do not contain this information.",
            "citations": [],
            "grounded": False,
            "backend": "none",
            "passages": [],
        }
    context = "\n\n".join(
        f"[{i}] ({p['document_title']}, {p['locator']})\n{p['content']}" for i, p in enumerate(passages, start=1)
    )
    text_out = llm.generate(f"Context:\n{context}\n\nQuestion: {question}", system=SYSTEM, max_tokens=600)
    backend = llm.chat_backend() if text_out else "extractive"
    if not text_out:
        text_out = _extractive(question, passages) or "The uploaded documents do not contain this information."
    cited = sorted({int(n) for n in re.findall(r"\[(\d+)\]", text_out) if 1 <= int(n) <= len(passages)})
    # A generated answer with no valid citation is not trusted as grounded.
    grounded = bool(cited)
    citations = [
        {
            "n": n,
            **{k: passages[n - 1][k] for k in ("document_id", "document_title", "locator", "page", "chunk_id")},
            "excerpt": passages[n - 1]["content"][:400],
        }
        for n in cited
    ]
    return {"answer": text_out, "citations": citations, "grounded": grounded, "backend": backend, "passages": passages}
