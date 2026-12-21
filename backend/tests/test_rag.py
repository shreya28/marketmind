import io

from docx import Document as Docx

REPORT = (
    "Tenkasi retail outlook. The main threats identified are rising commercial rents near the bus stand and "
    "competition from two established supermarkets on the main road. "
    "Opportunities include the growing residential area to the north and weekly market footfall. "
    "Key financial assumptions are a cost of goods of 82 percent and 250 daily customers."
)


def _upload(client, name, data, ctype="text/plain"):
    return client.post("/api/v1/documents", files={"file": (name, data, ctype)}, data={"title": name})


def test_upload_and_grounded_answer(analyst, viewer):
    r = _upload(analyst, "outlook.txt", REPORT.encode())
    assert r.status_code == 201, r.text
    doc = r.json()
    assert doc["status"] == "ready" and doc["chunk_count"] >= 1
    assert doc["embedding_model"] == "lexical-hash-v1"  # no model in tests -> lexical fallback
    a = viewer.post("/api/v1/documents/ask", json={"question": "What are the major threats identified?"}).json()
    assert a["grounded"] is True
    assert a["citations"][0]["document_title"] == "outlook.txt"
    assert "rents" in a["answer"]
    assert a["backend"] == "extractive"


def test_unanswerable_question_is_not_invented(analyst, viewer):
    _upload(analyst, "outlook.txt", REPORT.encode())
    a = viewer.post("/api/v1/documents/ask", json={"question": "Quarterly GDP of Norway?"}).json()
    assert a["grounded"] is False
    assert "do not contain" in a["answer"]


def test_docx_csv_and_duplicate(analyst, viewer):
    d = Docx()
    d.add_heading("Competitor landscape", 1)
    d.add_paragraph("Kumar Supermarket and Velan Stores dominate the main bazaar area.")
    buf = io.BytesIO()
    d.save(buf)
    r = _upload(
        analyst,
        "landscape.docx",
        buf.getvalue(),
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    )
    assert r.status_code == 201 and r.json()["chunk_count"] >= 1
    csv = b"location,competitors\nTenkasi,12\nKadayanallur,7\n"
    assert _upload(analyst, "comp.csv", csv, "text/csv").status_code == 201
    dup = _upload(analyst, "again.csv", csv, "text/csv")
    assert dup.status_code == 409 and dup.json()["error"]["code"] == "duplicate_document"
    a = viewer.post("/api/v1/documents/ask", json={"question": "Which supermarkets dominate the bazaar?"}).json()
    assert any(c["document_title"] == "landscape.docx" for c in a["citations"])
    assert "section 'Competitor landscape'" in [c["locator"] for c in a["citations"]]


def test_rejects_bad_files(analyst, viewer):
    assert _upload(analyst, "x.exe", b"MZ...").json()["error"]["code"] == "unsupported_type"
    assert _upload(analyst, "fake.pdf", b"not a pdf").json()["error"]["code"] == "invalid_file"
    assert _upload(viewer, "v.txt", b"viewer cannot upload").status_code == 403


def test_scoped_question_to_one_document(analyst, viewer):
    d1 = _upload(analyst, "a.txt", REPORT.encode()).json()
    _upload(analyst, "b.txt", b"Threats in Madurai include flooding of low-lying markets.")
    a = viewer.post("/api/v1/documents/ask", json={"question": "threats", "document_ids": [d1["id"]]}).json()
    assert {c["document_id"] for c in a["citations"]} == {d1["id"]}
