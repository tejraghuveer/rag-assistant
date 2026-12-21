import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  BookOpen,
  ArrowUp,
  Plus,
  FileText,
  Upload,
  ScanSearch,
  ChevronDown,
  X,
  LibraryBig,
  Check,
} from "lucide-react";
import { demo, lookup, read, request, type Source, type Turn } from "./browser";
import "./style.css";

type SetInfo = {
  id: string;
  name: string;
  files: string[];
  docs: Source[];
  chat: Turn[];
};
const make = (name: string): SetInfo => ({
  id: crypto.randomUUID().replaceAll("-", ""),
  name,
  files: [],
  docs: [],
  chat: [],
});
const key = demo ? "study.demo" : "study.api";
const initial: SetInfo[] = JSON.parse(localStorage.getItem(key) || "null") || [
  make("My study set"),
];
const example =
  "A stack uses last in, first out (LIFO) order. Push adds an element to the top. Pop removes the top element. A queue uses first in, first out (FIFO) order.";
function App() {
  const [sets, setSets] = useState(initial),
    [id, select] = useState(initial[0].id);
  const set = sets.find((s) => s.id === id)!;
  const [busy, status] = useState(""),
    [error, fail] = useState(""),
    [q, ask] = useState("");
  const [notes, write] = useState(""),
    [title, name] = useState(""),
    [paste, tab] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null),
    bottom = useRef<HTMLDivElement>(null);
  function save(updater: SetInfo[] | ((prev: SetInfo[]) => SetInfo[])) {
    setSets((prev) => {
      const next = typeof updater === "function" ? updater(prev) : updater;
      localStorage.setItem(
        key,
        JSON.stringify(demo ? next : next.map((s) => ({ ...s, chat: [] }))),
      );
      return next;
    });
  }
  function update(change: Partial<SetInfo>, targetId = id) {
    save((prev) =>
      prev.map((s) => (s.id === targetId ? { ...s, ...change } : s)),
    );
  }
  useEffect(() => {
    if (demo) return;
    let active = true;
    status("Opening study set…");
    request("/history?group=" + id)
      .then((chat) => {
        if (active) update({ chat }, id);
      })
      .catch(() => {
        if (active) fail("Could not connect to the study API.");
      })
      .finally(() => {
        if (active) status("");
      });
    return () => {
      active = false;
    };
  }, [id]);
  useEffect(() => {
    bottom.current?.scrollIntoView({ block: "nearest" });
  }, [set.chat]);
  async function add(file: File | null, text = notes, label = title) {
    fail("");
    status("Indexing material…");
    try {
      let filename = file?.name || (label.trim() || "Notes") + ".txt",
        docs = set.docs;
      if (demo) docs = docs.concat(await read(file, text, filename));
      else {
        const form = new FormData();
        form.append("group", id);
        if (file) form.append("file", file);
        else {
          form.append("notes", text);
          form.append("title", label);
        }
        filename = (await request("/upload", form)).file;
      }
      update({ files: [...new Set([...set.files, filename])], docs });
      dialog.current?.close();
      write("");
      name("");
      if (text === example) ask("What does pop do in a stack?");
    } catch (e) {
      fail((e as Error).message);
    } finally {
      status("");
    }
  }
  async function submit() {
    if (!q.trim() || busy) return;
    fail("");
    status(
      demo
        ? "Searching notes… First use downloads MiniLM."
        : "Checking sources…",
    );
    try {
      const turn = demo
        ? await lookup(q, set.docs)
        : await request("/ask", JSON.stringify({ question: q, group: id }));
      update({ chat: [...set.chat, turn] });
      ask("");
    } catch (e) {
      fail((e as Error).message);
    } finally {
      status("");
    }
  }
  function open(mode: boolean) {
    tab(mode);
    fail("");
    dialog.current?.showModal();
  }
  const feedback = (
    <div role="status" className={error ? "text-red-700" : "text-indigo-700"}>
      {error || busy}
    </div>
  );
  return (
    <>
      <header>
        <div className="brand">
          <span>
            <BookOpen />
          </span>
          StudyLens
        </div>
        <span className="tag">
          {demo ? "Browser demo · Local search" : "Study workspace"}
        </span>
      </header>
      <main>
        <aside>
          <div className="flex items-center justify-between">
            <label htmlFor="sets">Study set</label>
            <button
              disabled={!!busy}
              title="New study set"
              onClick={() => {
                const s = prompt("Name your new study set")?.trim();
                if (s) {
                  const item = make(s);
                  save([...sets, item]);
                  select(item.id);
                  ask("");
                  fail("");
                }
              }}
            >
              <Plus size={19} />
            </button>
          </div>
          <select
            id="sets"
            value={id}
            disabled={!!busy}
            onChange={(e) => {
              select(e.target.value);
              ask("");
              fail("");
            }}
          >
            {sets.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
          <div className="flex items-center gap-2 mt-8 mb-3">
            <LibraryBig size={17} />
            Sources <small>{set.files.length}</small>
          </div>
          {set.files.map((f) => (
            <div className="file" key={f}>
              <FileText size={16} />
              {f}
            </div>
          ))}
          <button className="add" disabled={!!busy} onClick={() => open(false)}>
            <Plus size={16} />
            Add material
          </button>
          <p className="hint">
            {demo
              ? "Your notes and chat stay in this browser. Search returns passages from your sources."
              : "Questions and matching passages may be sent to Groq."}
          </p>
        </aside>
        <section>
          <div className="thread">
            {!set.chat.length && (
              <div className="intro">
                <div className="art">
                  <div className="sheet">
                    <i />
                    <i />
                    <i />
                    <i />
                  </div>
                  <ScanSearch size={58} strokeWidth={1.7} />
                </div>
                <h1>
                  {set.files.length
                    ? "Ask your first question"
                    : "Ask your notes"}
                </h1>
                <p>
                  {set.files.length
                    ? "Start with a concept from your material. Open any citation to read the original passage."
                    : "Bring your study material together and trace each answer back to the page it came from."}
                </p>
                {!set.files.length && (
                  <>
                    <div className="flex flex-wrap justify-center gap-3 mt-7">
                      <button className="primary" onClick={() => open(false)}>
                        <Upload size={18} />
                        Upload PDF
                      </button>
                      <button className="secondary" onClick={() => open(true)}>
                        <FileText size={18} />
                        Paste notes
                      </button>
                    </div>
                    <button
                      className="sample"
                      disabled={!!busy}
                      onClick={() => add(null, example, "Data structures")}
                    >
                      Try sample notes →
                    </button>
                  </>
                )}
              </div>
            )}
            {set.chat.map((t, i) => (
              <article key={i}>
                <div className="question">{t.question}</div>
                <div className="flex gap-2 items-center font-semibold mb-2">
                  <BookOpen size={18} color="#5247da" />
                  StudyLens
                </div>
                <div className="whitespace-pre-wrap">{t.answer}</div>
                {t.sources.map((s, j) => (
                  <details
                    key={j}
                    open={j === 0 && (demo || t.answer.includes("offline"))}
                  >
                    <summary>
                      [{j + 1}] {s.file} · p. {s.page} · chunk {s.chunk}{" "}
                      <ChevronDown size={14} />
                    </summary>
                    {s.text}
                  </details>
                ))}
              </article>
            ))}
            <div ref={bottom} />
          </div>
          <div className="composer">
            {feedback}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                submit();
              }}
            >
              <input
                aria-label="Question"
                maxLength={200}
                value={q}
                onChange={(e) => ask(e.target.value)}
                placeholder={
                  set.files.length
                    ? "Ask a question about your notes…"
                    : "Add material to start asking questions"
                }
                disabled={!set.files.length || !!busy}
              />
              <button
                className="primary"
                aria-label="Ask"
                disabled={!set.files.length || !q.trim() || !!busy}
              >
                <ArrowUp size={20} />
              </button>
            </form>
            <p className="hint text-center">
              {demo
                ? "Extractive search · No generated answers"
                : "Check citations against your original material."}
            </p>
          </div>
        </section>
      </main>
      <dialog ref={dialog}>
        <div className="flex justify-between mb-5">
          <b>Add material</b>
          <button aria-label="Close" onClick={() => dialog.current?.close()}>
            <X size={20} />
          </button>
        </div>
        <div className="flex gap-3 mb-5">
          <button
            className={!paste ? "primary" : "secondary"}
            onClick={() => tab(false)}
          >
            Upload PDF
          </button>
          <button
            className={paste ? "primary" : "secondary"}
            onClick={() => tab(true)}
          >
            Paste notes
          </button>
        </div>
        {paste ? (
          <>
            <input
              placeholder="Note title"
              maxLength={80}
              value={title}
              onChange={(e) => name(e.target.value)}
            />
            <textarea
              placeholder="Paste study notes here"
              value={notes}
              onChange={(e) => write(e.target.value)}
            />
            <button
              className="primary"
              disabled={!notes.trim() || !!busy}
              onClick={() => add(null)}
            >
              <Check size={16} />
              Save notes
            </button>
          </>
        ) : (
          <>
            <input
              type="file"
              aria-label="PDF"
              accept=".pdf"
              disabled={!!busy}
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) add(file);
                e.target.value = "";
              }}
            />
            <p className="hint">Text PDFs up to 8 MB and 100 pages.</p>
          </>
        )}
        {feedback}
      </dialog>
    </>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
