"""Course-level insights: extractive summary, keywords and theme ranking.

Summary method (extractive, no text is generated):
  1. Split every comment into sentences and score each sentence's sentiment.
  2. Represent sentences as TF-IDF vectors of their English-normalised words,
     so "sir valo bujhay" and "sir explains well" land close together.
  3. Rank sentences by centrality (cosine similarity to the group centroid) and
     pick them with Maximal Marginal Relevance (MMR) to avoid repeating a point.
  4. "similar" = how many other sentences say nearly the same thing.
"""
from collections import Counter

import numpy as np
from sklearn.feature_extraction.text import ENGLISH_STOP_WORDS, TfidfVectorizer
from sklearn.metrics.pairwise import cosine_similarity

from .moderation import moderate
from .sentiment import analyse, label_for
from .text import sentences
from .themes import aspects

_STOP = set(ENGLISH_STOP_WORDS) | {
    "sir", "madam", "maam", "teacher", "teachers", "course", "courses", "class", "classes", "student",
    "students", "subject", "really", "also", "lot", "gives", "give", "does", "do", "is", "was", "happens",
    "comes", "come", "feels", "felt", "will", "would", "can", "could", "any", "anything", "all", "every",
    "everyone", "us", "times", "day", "like", "make", "made", "way", "things", "thing", "need", "needs",
    "want", "get", "got", "think", "sometimes", "often", "always", "ever", "now", "please", "notdone",
    "lacking", "suggest_if", "needs_improvement", "no_comment", "excessively", "very", "too", "more", "most",
    "good", "great", "nice", "bad", "well", "better", "best", "teaches", "teach", "teaching", "taught",
    "explains", "explain", "much", "many", "provide", "share", "upload", "arrange", "arranged",
    "roll", "email", "mail", "phone", "name", "id", "number",
}


def _singular(tok):
    if len(tok) > 3 and tok.endswith("s") and not tok.endswith(("ss", "us", "is")):
        return tok[:-1]
    return tok
_KEYWORD_LABELS = {"too_fast": "too fast", "not_working": "not working", "on_time": "on time",
                   "over_head": "hard to follow", "needs_improvement": "needs improvement"}


def _tokens_for_tfidf(text):
    res = analyse(text)
    return [_singular(t) for t in res.get("tokens", []) if len(t) > 1 and t not in _STOP and not t.isdigit()]


def _mmr(sim_to_centroid, sim_matrix, k, lam=0.7):
    chosen = []
    candidates = list(range(len(sim_to_centroid)))
    while candidates and len(chosen) < k:
        best, best_val = None, -1e9
        for i in candidates:
            redundancy = max((sim_matrix[i][j] for j in chosen), default=0.0)
            val = lam * sim_to_centroid[i] - (1 - lam) * redundancy
            if val > best_val:
                best, best_val = i, val
        chosen.append(best)
        candidates.remove(best)
    return chosen


def summarise(items, k=3):
    """items: [{'text', 'score'}] -> up to k representative sentences with 'similar' counts."""
    if not items:
        return []
    docs = [" ".join(_tokens_for_tfidf(it["text"])) or it["text"].lower() for it in items]
    try:
        vec = TfidfVectorizer(ngram_range=(1, 2), sublinear_tf=True, token_pattern=r"[^\s]+")
        X = vec.fit_transform(docs)
    except ValueError:           # empty vocabulary
        return [{"text": it["text"], "score": it["score"], "similar": 1} for it in items[:k]]
    centroid = np.asarray(X.mean(axis=0))
    sim_c = cosine_similarity(X, centroid).ravel()
    # prefer sentences of a readable length
    lengths = np.array([len(it["text"].split()) for it in items])
    sim_c = sim_c * np.where((lengths >= 4) & (lengths <= 35), 1.0, 0.75)
    sim_m = cosine_similarity(X)
    chosen = _mmr(sim_c, sim_m, k)
    # support: sentences closest to each chosen point
    support = Counter()
    for i in range(len(items)):
        j = max(chosen, key=lambda c: sim_m[i][c])
        if i == j or sim_m[i][j] >= 0.2:
            support[j] += 1
    return [{"text": items[c]["text"], "score": items[c]["score"], "similar": max(1, support[c])}
            for c in chosen]


def keywords(texts, top=12):
    pairs = [(t, " ".join(_tokens_for_tfidf(t))) for t in texts]
    pairs = [(t, d) for t, d in pairs if d.strip()]
    if not pairs:
        return []
    texts_used, docs = [t for t, _ in pairs], [d for _, d in pairs]
    if not docs:
        return []
    try:
        vec = TfidfVectorizer(ngram_range=(1, 2), sublinear_tf=True, token_pattern=r"[^\s]+",
                              min_df=1, max_features=3000)
        X = vec.fit_transform(docs)
    except ValueError:
        return []
    weights = np.asarray(X.sum(axis=0)).ravel()
    doc_freq = np.asarray((X > 0).sum(axis=0)).ravel()
    terms = vec.get_feature_names_out()
    order = np.argsort(-weights)
    out, used = [], set()
    for idx in order:
        term = terms[idx]
        parts = term.split()
        if len(parts) == 2 and doc_freq[idx] < 2:      # bigrams must repeat to count
            continue
        if any(p in used for p in parts) and len(parts) == 1:
            continue
        if len(parts) == 2 and all(p in used for p in parts):     # both words already listed
            continue
        used.update(parts)
        out.append({"term": _KEYWORD_LABELS.get(term, term.replace("_", " ")), "_raw": term,
                    "weight": round(float(weights[idx]), 3), "count": int(doc_freq[idx])})
        if len(out) >= top:
            break
    # sentiment of each keyword = mean sentiment of the comments that use it
    for kw in out:
        raw_term = kw.pop("_raw")
        users = [t for t, d in zip(texts_used, docs) if raw_term in d]
        scores = [analyse(t)["score"] for t in users[:40]]
        kw["sentiment"] = label_for(sum(scores) / len(scores)) if scores else "neutral"
    return out


def insights(comments, k=3):
    """comments: list of strings (one per comment field). Returns the course-level report."""
    texts, flagged = [], 0
    for c in comments:
        c = (c or "").strip()
        if not c:
            continue
        mod = moderate(c)
        if mod["flagged"]:
            flagged += 1          # abusive comments are counted but kept out of the summary
            continue
        texts.append(c)

    per_comment = [analyse(t) for t in texts]
    used = [(t, r) for t, r in zip(texts, per_comment) if not r["trivial"]]
    dist = Counter(r["label"] for _, r in used)
    languages = Counter(r["language"] for _, r in used if r["language"] != "unknown")
    n = len(used)
    avg = round(sum(r["score"] for _, r in used) / n, 4) if n else 0.0

    theme_stats = {}
    for t, _ in used:
        for a in aspects(t):
            s = theme_stats.setdefault(a["theme"], {"theme": a["theme"], "label": a["label"],
                                                    "mentions": 0, "positive": 0, "neutral": 0, "negative": 0})
            s["mentions"] += 1
            s[a["sentiment"]] += 1
    themes = sorted(theme_stats.values(), key=lambda s: (-s["mentions"], s["label"]))
    issues = sorted((s for s in themes if s["negative"] > 0),
                    key=lambda s: (-s["negative"], -s["negative"] / s["mentions"]))[:5]
    strengths = sorted((s for s in themes if s["positive"] > 0),
                       key=lambda s: (-s["positive"], -s["positive"] / s["mentions"]))[:5]

    liked, concerns = [], []
    for t, _ in used:
        for sent in sentences(t):
            if len(sent.split()) < 2:
                continue
            r = analyse(sent)
            if r["trivial"]:
                continue
            if r["label"] == "positive" and not r["suggestion"]:
                liked.append({"text": sent, "score": r["score"]})
            elif r["label"] == "negative" or r["suggestion"]:
                concerns.append({"text": sent, "score": r["score"]})

    suggestions = sum(1 for _, r in used if r["suggestion"])
    return {
        "analysed": n,
        "skipped": len(texts) - n,
        "flagged": flagged,
        "sentiment": {"positive": dist.get("positive", 0), "neutral": dist.get("neutral", 0),
                      "negative": dist.get("negative", 0), "average": avg, "label": label_for(avg) if n else None},
        "languages": dict(languages),
        "suggestions": suggestions,
        "themes": themes,
        "topIssues": issues,
        "strengths": strengths,
        "summary": {"liked": summarise(liked, k), "improve": summarise(concerns, k)},
        "keywords": keywords([t for t, _ in used]),
        "headline": _headline(n, dist, issues, strengths),
    }


def _headline(n, dist, issues, strengths):
    if n == 0:
        return "No written comments to analyse yet."
    pos = round(100 * dist.get("positive", 0) / n)
    neg = round(100 * dist.get("negative", 0) / n)
    parts = [f"{n} comment{'s' if n != 1 else ''} analysed: {pos}% positive, {neg}% negative."]
    if strengths:
        parts.append(f"Most praised: {strengths[0]['label'].lower()}.")
    if issues:
        parts.append(f"Main concern: {issues[0]['label'].lower()} ({issues[0]['negative']} "
                     f"negative mention{'s' if issues[0]['negative'] != 1 else ''}).")
    return " ".join(parts)

