"""Feedback Intelligence API (FastAPI).

Called only by the Express backend, never by browsers. When NLP_API_KEY is set,
every request except /health must send the same value in the X-NLP-Key header.
"""
import hmac
import os
import time
from typing import List, Optional, Union

from fastapi import Depends, FastAPI, Header, HTTPException
from pydantic import BaseModel, Field, field_validator

from . import lexicons
from .moderation import moderate
from .sentiment import analyse, label_for
from .summary import insights
from .text import GLOSS, LEXICON
from .themes import THEMES, aspects

VERSION = "1.0.0"
MAX_TEXT = 3000
STARTED = time.time()

app = FastAPI(title="Feedback Intelligence API", version=VERSION,
              description="Sentiment, themes, summaries and abuse filtering for English and Banglish course feedback.")


def require_key(x_nlp_key: Optional[str] = Header(default=None)):
    expected = os.environ.get("NLP_API_KEY", "")
    if expected and not hmac.compare_digest(x_nlp_key or "", expected):
        raise HTTPException(status_code=401, detail="Invalid or missing X-NLP-Key")


class CommentIn(BaseModel):
    id: Optional[str] = None
    field: Optional[str] = None
    text: str = ""

    @field_validator("text")
    @classmethod
    def _trim(cls, v):
        return (v or "")[:MAX_TEXT]


class AnalyzeIn(BaseModel):
    comments: List[CommentIn] = Field(default_factory=list, max_length=200)


class InsightsIn(BaseModel):
    comments: List[Union[str, CommentIn]] = Field(default_factory=list, max_length=5000)
    k: int = Field(default=3, ge=1, le=8)


class TextIn(BaseModel):
    text: str = Field(default="", max_length=MAX_TEXT)


@app.get("/health")
def health():
    return {"status": "ok", "version": VERSION, "uptimeSeconds": round(time.time() - STARTED),
            "lexicon": {"english": len(LEXICON), "banglish": len(GLOSS),
                        "abuse": len(lexicons.ABUSE_LEXICON), "themes": len(THEMES)}}


def _analyse_comment(c: CommentIn) -> dict:
    s = analyse(c.text)
    mod = moderate(c.text)
    out = {
        "id": c.id, "field": c.field,
        "sentiment": s["label"], "score": s["score"], "language": s["language"],
        "suggestion": s["suggestion"], "trivial": s["trivial"],
        "themes": [] if s["trivial"] else aspects(c.text),
        "flagged": mod["flagged"], "categories": mod["categories"],
    }
    if mod["flagged"]:
        out["masked"] = mod["masked"]
    return out


@app.post("/analyze", dependencies=[Depends(require_key)])
def analyze(body: AnalyzeIn):
    """Per-comment analysis for one feedback submission."""
    results = [_analyse_comment(c) for c in body.comments]
    scored = [r["score"] for r in results if not r["trivial"]]
    overall = None
    if scored:
        avg = sum(scored) / len(scored)
        overall = {"label": label_for(avg), "score": round(avg, 4)}
    return {"version": VERSION, "results": results, "overall": overall}


@app.post("/insights", dependencies=[Depends(require_key)])
def course_insights(body: InsightsIn):
    """Course-level report for many comments (summary, top issues, keywords)."""
    texts = [c if isinstance(c, str) else c.text for c in body.comments]
    report = insights([t[:MAX_TEXT] for t in texts], k=body.k)
    report["version"] = VERSION
    return report


@app.post("/explain", dependencies=[Depends(require_key)])
def explain(body: TextIn):
    """Shows each step for one comment (useful for demonstrations and debugging)."""
    s = analyse(body.text)
    return {
        "input": body.text,
        "language": s["language"],
        "normalisedEnglish": s["normalised"],
        "sentiment": {"label": s["label"], "score": s["score"], "suggestion": s["suggestion"]},
        "themes": aspects(body.text),
        "moderation": moderate(body.text),
    }
