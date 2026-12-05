"""Abusive-language filter (English, Banglish, Bangla script).

Catches disguised spellings too: leetspeak (sh1t, b@l), stretched letters
(fuuuck), masked letters (f**k, sh*t) and spaced letters (f u c k).
Matching words are masked as their first letter plus asterisks.
"""
import re

from .lexicons import ABUSE_LEXICON, ABUSE_PREFIXES, ABUSE_SAFE_WORDS

_LEET = str.maketrans({"0": "o", "1": "i", "3": "e", "4": "a", "5": "s", "7": "t", "@": "a", "$": "s", "!": "i"})
_WORD = re.compile(r"[^\s]+")


def _collapse(word, keep=2):
    return re.sub(r"(.)\1{%d,}" % keep, r"\1" * keep, word)


def normalise(word: str) -> str:
    w = word.lower().strip(".,!?;:'\"()[]{}<>").translate(_LEET)
    w = re.sub(r"[^\wঀ-৿*]", "", w)
    return _collapse(w)


_LEXICON = {normalise(k): v for k, v in ABUSE_LEXICON.items()}
# Stretched spellings ("baaal", "shiiit") are matched with repeated letters collapsed. Collapsed forms
# shorter than 3 letters are left out: "ass" would become "as" and flag every "as" in a comment.
_LEXICON_SINGLE = {s: v for s, v in ((_collapse(k, 1), v) for k, v in _LEXICON.items()) if len(s) >= 3}
_PREFIXES = {normalise(k): v for k, v in ABUSE_PREFIXES.items()}


def classify_word(word: str):
    """Category ('severe' / 'insult') of one word, or None."""
    w = normalise(word)
    if not w or set(w) == {"*"}:
        return None
    if w in ABUSE_SAFE_WORDS or word.lower() in ABUSE_SAFE_WORDS:
        return None
    if w in _LEXICON:
        return _LEXICON[w]
    single = _collapse(w, 1)
    if single in _LEXICON_SINGLE:
        return _LEXICON_SINGLE[single]
    for prefix, cat in _PREFIXES.items():
        if w.startswith(prefix) or single.startswith(prefix):
            return cat
    if "*" in w and len(w) >= 3 and w[0] != "*":          # masked letters: f**k, sh*t
        pattern = re.compile("^" + re.escape(w).replace(r"\*", "[a-z]") + "$")
        for key, cat in _LEXICON.items():
            if len(key) >= 4 and pattern.match(key):
                return cat
    return None


def _mask(word: str) -> str:
    letters = [i for i, ch in enumerate(word) if ch.isalnum() or ch in "*@$"]
    if not letters:
        return word
    chars = list(word)
    for i in letters[1:]:
        chars[i] = "*"
    return "".join(chars)


def moderate(text: str) -> dict:
    """{flagged, categories, count, masked}"""
    text = text or ""
    matches = list(_WORD.finditer(text))
    spans, cats = [], []
    for m in matches:
        cat = classify_word(m.group())
        if cat:
            spans.append((m.start(), m.end()))
            cats.append(cat)
    # spaced-out letters: "f u c k"
    run = []
    for m in matches + [None]:
        if m is not None and len(m.group()) == 1 and m.group().isalpha():
            run.append(m)
            continue
        if len(run) >= 3:
            joined = "".join(x.group() for x in run)
            cat = classify_word(joined)
            if cat:
                spans.extend((x.start(), x.end()) for x in run[1:])
                cats.append(cat)
        run = []
    if not spans:
        return {"flagged": False, "categories": [], "count": 0, "masked": text}
    masked = list(text)
    for start, end in spans:
        piece = _mask(text[start:end]) if end - start > 1 else "*"
        masked[start:end] = list(piece)
    order = ["severe", "insult"]
    return {"flagged": True, "categories": [c for c in order if c in cats], "count": len(cats),
            "masked": "".join(masked)}
