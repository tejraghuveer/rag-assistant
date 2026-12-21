"""Run against a folder of PDF/TXT files and a separately labeled CSV."""

import csv
import sys
import tempfile
from pathlib import Path
from pipeline import Index

if __name__ == "__main__":
    folder, labels = map(Path, sys.argv[1:])
    with labels.open(encoding="utf-8-sig", newline="") as f:
        rows = list(csv.DictReader(f))
    if not rows or len(set(row["question"] for row in rows)) != len(rows):
        raise ValueError("Label distinct questions first.")
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as root:
        index = Index(Path(root))
        for p in sorted(folder.iterdir()):
            if p.suffix.lower() in {".pdf", ".txt"}:
                index.add("eval", p.name, p.read_bytes())
        total = 0
        for n, row in enumerate(rows, 1):
            hits = index.search("eval", row["question"])
            ok = any(
                h["file"] == row["file"]
                and h["page"] == int(row["page"])
                and h["chunk"] == int(row["chunk"])
                for h in hits
            )
            total += ok
            print(n, "hit" if ok else "miss")
        print(f"Hit@3 = {total}/{len(rows)} ({total / len(rows):.1%})")
