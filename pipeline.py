"""Page-aware MiniLM retrieval. Run python pipeline.py --help for the CLI."""

import argparse
import hashlib
import os
from pathlib import Path
from threading import RLock

MODEL = "sentence-transformers/all-MiniLM-L6-v2"
ROOT = Path(os.getenv("STUDYLENS_DATA", "data"))
LOCK = RLock()


def pages(name, raw):
    if name.lower().endswith(".pdf"):
        import pymupdf

        try:
            with pymupdf.open(stream=raw, filetype="pdf") as pdf:
                if pdf.needs_pass or len(pdf) > 100:
                    raise ValueError
                return [p.get_text(sort=True) for p in pdf]
        except (RuntimeError, ValueError) as exc:
            raise ValueError(
                "Use a readable, unlocked PDF of up to 100 pages."
            ) from exc
    return [raw.decode("utf-8-sig")]


def spans(length, size=500, overlap=50):
    if not 0 <= overlap < size:
        raise ValueError("Invalid overlap")
    for start in range(0, length, size - overlap):
        yield start, min(length, start + size)
        if start + size >= length:
            break


def chunks(text, tokenizer):
    offsets = tokenizer(
        text,
        add_special_tokens=False,
        truncation=False,
        return_offsets_mapping=True,
        verbose=False,
    )["offset_mapping"]
    for start, end in spans(len(offsets)):

        def extract(i, j):
            return text[offsets[i][0] : offsets[j - 1][1]]

        windows = [
            extract(start + i, start + j) for i, j in spans(end - start, 240, 30)
        ]
        yield extract(start, end), windows


class Index:
    def __init__(self, root=ROOT, model=None):
        import chromadb

        if model is None:
            from sentence_transformers import SentenceTransformer

            model = SentenceTransformer(os.getenv("MODEL_PATH", MODEL), device="cpu")
        self.model = model
        self.db = chromadb.PersistentClient(
            path=str(root / "vectors")
        ).get_or_create_collection(
            "study_v1", metadata={"hnsw:space": "cosine"}, embedding_function=None
        )

    def embed(self, texts):
        return self.model.encode(
            texts, normalize_embeddings=True, batch_size=8, show_progress_bar=False
        ).tolist()

    def add(self, group, name, raw):
        doc = hashlib.sha256(
            group.encode() + b"\0" + name.encode() + b"\0" + raw
        ).hexdigest()
        ids, docs, meta, windows = [], [], [], []
        count = 0
        for page, text in enumerate(pages(name, raw), 1):
            if len(text) > 250000:
                raise ValueError("Page too long")
            for body, parts in chunks(text, self.model.tokenizer):
                count += 1
                if count > 250:
                    raise ValueError("Split the document into smaller files.")
                for i, part in enumerate(parts):
                    ids.append(f"{doc}-{count}-{i}")
                    docs.append(body)
                    meta.append(
                        dict(group=group, file=name, page=page, chunk=count, doc=doc)
                    )
                    windows.append(part)
        if not ids:
            raise ValueError("No readable text. Scans need OCR first.")
        self.db.upsert(
            ids=ids, documents=docs, metadatas=meta, embeddings=self.embed(windows)
        )
        return count

    def search(self, group, question, k=3, threshold=0.38):
        result = self.db.query(
            query_embeddings=self.embed([question]),
            where={"group": group},
            n_results=k * 3,
        )
        hits, seen = [], set()
        for m, body, d in zip(
            result["metadatas"][0],
            result["documents"][0],
            result["distances"][0],
            strict=True,
        ):
            key = (m["doc"], m["chunk"])
            if key in seen or 1 - d < threshold:
                continue
            seen.add(key)
            hits.append(
                dict(
                    file=m["file"],
                    page=m["page"],
                    chunk=m["chunk"],
                    text=body,
                    score=round(1 - d, 4),
                )
            )
            if len(hits) == k:
                break
        return hits


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("question")
    parser.add_argument("--add", type=Path, nargs="+", default=[])
    args = parser.parse_args()
    index = Index()
    for file in args.add:
        index.add("cli", file.name, file.read_bytes())
    matches = index.search("cli", args.question)
    for hit in matches:
        print("{file} p.{page} #{chunk} ({score})\n{text}".format(**hit))
    if not matches:
        print("Not in your notes")
