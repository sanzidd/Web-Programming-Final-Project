"""Accuracy check on the labelled comments in data/eval_comments.jsonl.

Run:  .venv/bin/python evaluate.py                 development set (rules were tuned on it)
      .venv/bin/python evaluate.py --heldout       held-out set (written separately, never tuned on)
Add --errors to list the misclassified comments.

Two systems are compared:
  * plain VADER (the standard English model, no Banglish handling)
  * this service (Banglish normalisation + course-feedback lexicon + VADER)
"""
import json
import sys
from collections import defaultdict
from pathlib import Path

from vaderSentiment.vaderSentiment import SentimentIntensityAnalyzer

from app.sentiment import analyse, label_for

LABELS = ["positive", "neutral", "negative"]


def load():
    name = "heldout_comments.jsonl" if "--heldout" in sys.argv else "eval_comments.jsonl"
    path = Path(__file__).parent / "data" / name
    return [json.loads(line) for line in path.read_text(encoding="utf-8").splitlines() if line.strip()]


def scores(gold, pred):
    acc = sum(g == p for g, p in zip(gold, pred)) / len(gold)
    f1s = []
    for lab in LABELS:
        tp = sum(g == lab and p == lab for g, p in zip(gold, pred))
        fp = sum(g != lab and p == lab for g, p in zip(gold, pred))
        fn = sum(g == lab and p != lab for g, p in zip(gold, pred))
        prec = tp / (tp + fp) if tp + fp else 0.0
        rec = tp / (tp + fn) if tp + fn else 0.0
        f1s.append(2 * prec * rec / (prec + rec) if prec + rec else 0.0)
    return acc, sum(f1s) / len(f1s)


def main():
    rows = load()
    plain = SentimentIntensityAnalyzer()
    gold = [r["label"] for r in rows]
    ours = [analyse(r["text"])["label"] for r in rows]
    base = [label_for(plain.polarity_scores(r["text"])["compound"]) for r in rows]

    which = "held-out" if "--heldout" in sys.argv else "development"
    print(f"Labelled comments ({which} set): {len(rows)}\n")
    print(f"{'Subset':<12}{'n':>5}   {'VADER acc':>9} {'macro-F1':>9}   {'Ours acc':>9} {'macro-F1':>9}")
    groups = defaultdict(list)
    for i, r in enumerate(rows):
        groups[r["lang"]].append(i)
    groups = {"all": list(range(len(rows))), **dict(groups)}
    for name, idx in groups.items():
        g = [gold[i] for i in idx]
        b_acc, b_f1 = scores(g, [base[i] for i in idx])
        o_acc, o_f1 = scores(g, [ours[i] for i in idx])
        print(f"{name:<12}{len(idx):>5}   {b_acc:>9.1%} {b_f1:>9.2f}   {o_acc:>9.1%} {o_f1:>9.2f}")

    print("\nConfusion matrix (ours), rows = true label:")
    print(" " * 10 + "".join(f"{lab[:3]:>6}" for lab in LABELS))
    for lab in LABELS:
        counts = [sum(1 for g, p in zip(gold, ours) if g == lab and p == pl) for pl in LABELS]
        print(f"{lab:<10}" + "".join(f"{c:>6}" for c in counts))

    if "--errors" in sys.argv:
        print("\nMisclassified:")
        for r, p in zip(rows, ours):
            if r["label"] != p:
                res = analyse(r["text"])
                print(f"  [{r['label']} -> {p} {res['score']:+.2f}] {r['text']}  =>  {res['normalised']}")


if __name__ == "__main__":
    main()
