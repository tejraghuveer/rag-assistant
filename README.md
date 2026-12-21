# StudyLens

[Try the browser demo](https://tejraghuveer.github.io/rag-assistant/) · [Chat2Study](https://github.com/tejraghuveer/chat2study) · [Retrieval test run](https://github.com/tejraghuveer/rag-assistant/actions/runs/50822627986)

Chat2Study turns chat transcripts into study notes. StudyLens helps you find evidence in those notes. Choose **Try sample notes**, submit the suggested question, then open the citation. Ask “What is the capital of Australia?” to test the refusal on the same material.

![StudyLens source import](docs/home.png)

## Two ways to run

| | Public browser demo | Local Python app |
|---|---|---|
| Import | PDF.js or pasted text | PyMuPDF or pasted text |
| Retrieval | Quantized MiniLM in the browser, keyword fallback during a slow or failed load | Sentence Transformers and persistent Chroma |
| Response | Matching passages with expandable citations | Groq selects exact quotations, or excerpts when no key is set |
| Storage | Browser local storage, subject to quota and clearing | Chroma and SQLite in `data/`, set IDs in the browser |

The demo downloads model files on demand. Notes stay in the browser. The API sends the question and retrieved text to Groq only when configured. Use non-sensitive examples. This prototype uses random set IDs for separation and has no user authentication.

![Expandable citation in the browser demo](docs/chat.png)

## Python pipeline

```mermaid
flowchart LR
  A[PDF or notes] --> B[Page-aware chunking]
  B --> C[MiniLM windows]
  C --> D[(Chroma)]
  Q[Question] --> E[MiniLM]
  E --> D
  D --> F{Enough similarity?}
  F -- No --> R[Not in your notes]
  F -- Yes --> G[Top three distinct chunks]
  G --> H[Groq quote selection]
  H --> I{Exact quoted text and valid source?}
  I -- Yes --> J[Answer with citations]
  I -- No --> R
  J --> K[(SQLite history)]
  R --> K
```

Chunks stay on one page so citations have an unambiguous page number. A 500-wordpiece parent keeps nearby context together. A 50-wordpiece overlap repeats boundary text at a modest storage cost. [MiniLM's model card](https://huggingface.co/sentence-transformers/all-MiniLM-L6-v2) specifies a 256-wordpiece limit. Each parent gets up to three 240-wordpiece windows with 30 overlap. The highest scoring window ranks the parent. This trades extra vectors for coverage of the whole passage. The browser uses separate 150-word windows with 30 overlap.

Cosine similarity below 0.38 is discarded. This starting threshold can miss paraphrases. Verifying a quotation prevents invented text but cannot establish relevance or completeness. Chat history is shown per set. Each query runs independently.

## Run locally

Use Python 3.11 and Node 24. In PowerShell, from the repository root, run

```powershell
python -m venv .venv
.venv\Scripts\python -m pip install torch --index-url https://download.pytorch.org/whl/cpu
.venv\Scripts\python -m pip install -r requirements.txt
npm ci
npm run build
.venv\Scripts\python -m uvicorn api:app --host 127.0.0.1 --port 8000
```

Open http://127.0.0.1:8000. The first import downloads MiniLM. Set `GROQ_API_KEY` in the server environment before startup for quote selection. Override `GROQ_MODEL` if needed. The default is `llama-3.1-8b-instant`. The provider boundary is `answer()` in api.py. Never put credentials in Vite variables. Without a key, retrieval still works.

For hot reload, set `$env:VITE_API_URL="http://127.0.0.1:8000"` and run `npm run dev` at http://localhost:5173. For the browser-only build, set `$env:VITE_DEMO="true"` before building. GitHub Actions publishes that build on pushes to main.

### CLI and tests

```powershell
.venv\Scripts\python pipeline.py "How do queues work?" --add sample/lesson-2.txt
.venv\Scripts\python -m pytest -q
.venv\Scripts\python evaluate.py sample sample/questions.csv
```

The CLI persists a separate collection scope. FastAPI exposes multipart `POST /upload` with group and file or notes, JSON `POST /ask` with group and question, and `GET /history?group=...`. Each group is a random 32-character lowercase hexadecimal ID. See /docs for the schema.

## Evaluation

**19/20 (95% Hit@3)** on the included synthetic computer science sample, reproduced locally and in CI. Each question has a labeled file, page and chunk. The first question about last-in-first-out ordering missed the stack passage. The sample has only 20 short one-chunk documents, so the result says little about long PDFs or similar passages. It measures Python retrieval only. Browser search, refusal accuracy, and LLM answers need separate evaluation.

To evaluate semester material, keep PDFs and UTF-8 text files under `private/notes/`. Label 20 distinct questions in `private/questions.csv` using the sample header. Page and document-wide chunk numbers start at 1. Run `python evaluate.py private/notes private/questions.csv` inside the virtual environment. Keep the labels and files private. Only publish aggregate results.

## Limitations

- Text PDFs only. Scanned pages need OCR. Import limits are 8 MB per PDF, 100 pages and 250 chunks per upload.
- Browser storage is limited. Clearing site data removes the demo library and local references to API sets.
- Local embedding uses CPU time and memory. A supported question makes at most one Groq request. Cost depends on model rates, prompt length and quota.
- Chroma works without a separate service. Multi-user hosting needs authentication, quotas, persistent storage and document access controls. PostgreSQL with pgvector could keep permissions and vectors together.
- CI checks the provider boundary with simulated responses. A real Groq call has not been verified.
