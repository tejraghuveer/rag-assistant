export type Source = {
  file: string;
  page: number;
  chunk: number;
  text: string;
};
export type Turn = { question: string; answer: string; sources: Source[] };
export const api = import.meta.env.VITE_API_URL || "";
export const demo = import.meta.env.VITE_DEMO === "true";
export async function request(path: string, body?: FormData | string) {
  const res = await fetch(
    api + path,
    body
      ? {
          method: "POST",
          body,
          headers:
            typeof body === "string"
              ? { "Content-Type": "application/json" }
              : {},
        }
      : {},
  );
  const data = await res.json();
  if (!res.ok)
    throw Error(
      typeof data.detail === "string" ? data.detail : "Request failed",
    );
  return data;
}
export async function read(file: File | null, text: string, name: string) {
  let pages = [text];
  if (file) {
    if (file.size > 8e6) throw Error("Choose a PDF up to 8 MB.");
    const pdf = await import("pdfjs-dist");
    pdf.GlobalWorkerOptions.workerSrc = (
      await import("pdfjs-dist/build/pdf.worker.min.mjs?url")
    ).default;
    const task = pdf.getDocument({ data: await file.arrayBuffer() });
    const doc = await task.promise;
    if (doc.numPages > 100) throw Error("Choose up to 100 pages.");
    pages = [];
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i);
      pages.push(
        (await page.getTextContent()).items
          .map((x) => ("str" in x ? x.str : ""))
          .join(" "),
      );
    }
    await task.destroy();
  }
  const chunks: Source[] = [];
  pages.forEach((p, i) => {
    const words = p.trim().split(/\s+/);
    if (!words[0]) return;
    for (let j = 0; j < words.length; j += 120) {
      chunks.push({
        file: name,
        page: i + 1,
        chunk: chunks.length + 1,
        text: words.slice(j, j + 150).join(" "),
      });
      if (j + 150 >= words.length) break;
    }
  });
  if (!chunks.length) throw Error("No text found. Scans need OCR first.");
  if (chunks.length > 250) throw Error("Split this file into smaller parts.");
  return chunks;
}
let encoder: Promise<any> | undefined;
async function load() {
  const { pipeline, env } = await import("@huggingface/transformers");
  env.allowLocalModels = false;
  return pipeline("feature-extraction", "Xenova/all-MiniLM-L6-v2", {
    dtype: "q8",
    device: "wasm",
  });
}
const cache = new Map<string, number[]>();
async function vector(text: string) {
  if (!cache.has(text)) {
    const model = await (encoder ??= load());
    const result = await model(text, { pooling: "mean", normalize: true });
    cache.set(text, Array.from(result.data));
  }
  return cache.get(text)!;
}
export async function lookup(question: string, docs: Source[]): Promise<Turn> {
  let sources: Source[] = [],
    answer = "Closest passages · MiniLM";
  try {
    await Promise.race([
      (encoder ??= load()),
      new Promise((_, reject) => setTimeout(reject, 12000)),
    ]);
    const q = await vector(question);
    const ranked = [];
    for (const src of docs) {
      const v = await vector(src.text);
      ranked.push({ src, score: q.reduce((s, x, i) => s + x * v[i], 0) });
    }
    sources = ranked
      .sort((a, b) => b.score - a.score)
      .filter((x) => x.score >= 0.38)
      .slice(0, 3)
      .map((x) => x.src);
  } catch {
    answer = "Closest passages · keyword fallback";
    const terms =
      question
        .toLowerCase()
        .match(/[a-z0-9]{3,}/g)
        ?.filter(
          (t) =>
            ![
              "the",
              "and",
              "how",
              "why",
              "can",
              "are",
              "for",
              "what",
              "where",
              "when",
              "which",
              "does",
              "that",
              "this",
              "from",
              "with",
              "have",
              "about",
              "explain",
            ].includes(t),
        ) || [];
    sources = docs
      .filter(
        (d) =>
          terms.length && terms.every((t) => d.text.toLowerCase().includes(t)),
      )
      .slice(0, 3);
  }
  return {
    question,
    answer: sources.length ? answer : "Not in your notes",
    sources,
  };
}
