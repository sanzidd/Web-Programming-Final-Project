"""Sentiment for English, Banglish and mixed comments.

Pipeline: Banglish -> English normalisation (text.to_english), then VADER, a
lexicon-and-rule sentiment model, extended with course-feedback vocabulary.
VADER returns a compound score in [-1, 1]; the usual +-0.05 cut-offs give the label.
"""
import re
from functools import lru_cache

from .text import VADER, to_english

POS_THRESHOLD = 0.05
NEG_THRESHOLD = -0.05

_TRIVIAL = re.compile(r"^\s*(?:n/?a|none|nothing|nil|no|nope|null|no comments?|no suggestions?|ok(?:ay)?|"
                      r"[-_.\s]*|kichu (?:nai|nei|na)|kichu bolar (?:nai|nei|nae)|nai|na)\s*[.!\u0964]*\s*$", re.IGNORECASE)
_SUGGESTION = re.compile(
    r"\b(?:should|could|would be|need(?:s|ed)?|please|kindly|recommend|suggest\w*|hope|wish|request|"
    r"it will be better|dorkar|ucit|uchit|uchito|hole valo|korle valo|jodi|chai|cai|"
    r"needs_improvement|suggest_if)\b", re.IGNORECASE)


def label_for(score: float) -> str:
    if score >= POS_THRESHOLD:
        return "positive"
    if score <= NEG_THRESHOLD:
        return "negative"
    return "neutral"


def is_trivial(text: str) -> bool:
    return not text or not text.strip() or bool(_TRIVIAL.match(text))


@lru_cache(maxsize=50000)
def analyse(text: str) -> dict:
    """Sentiment of one piece of text (cached: the result must not be modified)."""
    if is_trivial(text):
        return {"label": "neutral", "score": 0.0, "language": "unknown", "suggestion": False,
                "trivial": True, "normalised": ""}
    norm = to_english(text)
    compound = VADER.polarity_scores(norm.english)["compound"]
    return {
        "label": label_for(compound),
        "score": round(compound, 4),
        "language": norm.language,
        "suggestion": bool(_SUGGESTION.search(text) or _SUGGESTION.search(norm.english)),
        "trivial": False,
        "normalised": norm.english,
        "tokens": norm.tokens,
    }
