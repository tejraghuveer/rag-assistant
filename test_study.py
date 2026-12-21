import json
import re
from types import SimpleNamespace

import httpx
import numpy as np
import pymupdf
from fastapi.testclient import TestClient

import api
from pipeline import Index, spans, chunks


class Encoder:
    def tokenizer(self, s, **kwargs):
        return {"offset_mapping": [m.span() for m in re.finditer(r"\S+", s)]}

    def encode(self, texts, **kwargs):
        return np.array([[1.0, 0.0] if "trees" in t else [0.0, 1.0] for t in texts])


def test_windows():
    assert list(spans(0)) == []
    assert list(spans(500)) == [(0, 500)]
    assert list(spans(951)) == [(0, 500), (450, 950), (900, 951)]
    body, parts = next(chunks("word " * 499 + "trees", Encoder().tokenizer))
    assert parts[-1].endswith("trees") and body.endswith("trees")
    assert all(len(p.split()) <= 240 for p in parts)


def test_pipeline(tmp_path, monkeypatch):
    index = Index(tmp_path, Encoder())
    monkeypatch.setattr(api, "get_index", lambda: index)
    monkeypatch.setattr(api, "ROOT", tmp_path)
    monkeypatch.delenv("GROQ_API_KEY", raising=False)
    client = TestClient(api.app)
    group = "a" * 32
    with pymupdf.open() as pdf:
        pdf.new_page().insert_text((40, 40), "Ocean")
        pdf.new_page().insert_text((40, 40), "Green trees")
        raw = pdf.tobytes()
    for _ in range(2):
        r = client.post(
            "/upload", data=dict(group=group), files={"file": ("doc.pdf", raw)}
        )
        assert r.json()["chunks"] == 2
    assert index.db.count() == 2
    assert index.search("other", "trees") == []
    assert index.search(group, "trees")[0]["page"] == 2
    other = "b" * 32
    assert client.post("/upload", data=dict(group=other, notes="Ocean")).is_success
    assert (
        client.post("/ask", json=dict(group=other, question="trees")).json()["answer"]
        == api.REFUSAL
    )
    assert client.get("/history", params=dict(group=group)).json() == []
    turn = client.post("/ask", json=dict(group=group, question="trees")).json()
    assert turn["sources"][0]["file"] == "doc.pdf"
    assert client.get("/history", params=dict(group=group)).json() == [turn]
    assert (
        client.post(
            "/upload", data=dict(group=other), files={"file": ("bad.pdf", b"bad")}
        ).status_code
        == 400
    )


def test_grounding(monkeypatch):
    monkeypatch.setenv("GROQ_API_KEY", "test")
    hits = [{"text": "Green trees."}]
    for source, quote, expected in [
        (1, "Green trees.", "Green trees. [1]"),
        (2, "Green trees.", api.REFUSAL),
        (1, "Blue.", api.REFUSAL),
    ]:
        msg = json.dumps({"answers": [dict(source=source, quote=quote)]})
        response = httpx.Response(
            200,
            request=httpx.Request("POST", "https://example.org"),
            json={"choices": [{"message": {"content": msg}}]},
        )
        monkeypatch.setattr(httpx, "post", lambda *a, **kw: response)
        assert api.answer("what?", hits)[0] == expected
