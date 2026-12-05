import os

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.moderation import moderate
from app.sentiment import analyse
from app.summary import insights, keywords
from app.text import canon, to_english
from app.themes import aspects

import evaluate


# ---------- normalisation ----------
@pytest.mark.parametrize("a,b", [("bhalo", "valo"), ("valoo", "valo"), ("khub", "kub"), ("hoy", "hoi"),
                                 ("shesh", "ses"), ("bujhte", "bujte")])
def test_canonical_spelling(a, b):
    assert canon(a) == canon(b) or canon(a) == b


@pytest.mark.parametrize("text,expected", [
    ("valo na", "not_good"),
    ("bujhte pari na", "not_understand"),
    ("kono problem nai", "not_problem"),
    ("lab e kono equipment nai", "lacking"),
    ("projector kaj kore na", "not_working"),
    ("beshi fast poray", "too_fast"),
])
def test_banglish_negation_and_phrases(text, expected):
    assert expected in to_english(text).english


def test_language_identification():
    assert to_english("The lectures were clear").language == "en"
    assert to_english("Sir onek valo poran").language == "banglish"
    assert to_english("Sir teaches very well kintu lab equipment gula purano").language == "mixed"
    assert to_english("স্যার অনেক ভালো পড়ান").language == "bn"


# ---------- sentiment ----------
@pytest.mark.parametrize("text,label", [
    ("Excellent teaching, very helpful and friendly.", "positive"),
    ("Sir onek valo poran.", "positive"),
    ("Kono problem nai, sob valo.", "positive"),
    ("Classes are boring and monotonous.", "negative"),
    ("Sir er class kichu bujhi na.", "negative"),
    ("Onek fast poray, bujhte pari na.", "negative"),
    ("Exam questions were out of syllabus.", "negative"),
    ("Please upload the lecture slides after each class.", "neutral"),
    ("Aro practical class dorkar.", "neutral"),
    ("No comments.", "neutral"),
])
def test_sentiment_labels(text, label):
    assert analyse(text)["label"] == label


def test_suggestion_flag():
    assert analyse("More practical classes should be arranged.")["suggestion"] is True
    assert analyse("Excellent teaching.")["suggestion"] is False


def test_negation_does_not_leak_to_next_words():
    # "nai" negates "problem" only; "valo" stays positive
    assert analyse("kono problem nai, sob valo")["score"] > 0.3


# ---------- themes (aspect-based sentiment) ----------
def test_aspects_split_on_but():
    found = {a["theme"]: a["sentiment"] for a in aspects("Sir teaches very well but the projector doesn't work.")}
    assert found["teaching"] == "positive"
    assert found["facilities"] == "negative"


def test_banglish_theme_words():
    themes = {a["theme"] for a in aspects("Porikkhar prosno onek kothin chilo")}
    assert "assessment" in themes


# ---------- moderation ----------
@pytest.mark.parametrize("text", ["you are an idiot", "f**k this", "sh1t class", "f u c k", "fuuuuck", "sir ekta gadha",
                                  "what an ass", "shiiit", "baaal"])
def test_abuse_is_flagged(text):
    assert moderate(text)["flagged"]


@pytest.mark.parametrize("text", ["The ball and class pass", "assessment was fair", "Classes are useful", "valo",
                                  "The plan was followed exactly as announced", "As soon as possible please"])
def test_clean_text_not_flagged(text):
    assert not moderate(text)["flagged"]


def test_masking_keeps_first_letter_and_length():
    out = moderate("this is bullshit")["masked"]
    assert out == "this is b*******"


# ---------- course insights ----------
COMMENTS = [
    "Sir explains every topic clearly.", "Sir onek valo bujhay.", "Lectures are clear and helpful.",
    "Sir teaches too fast.", "Onek fast poray, bujhte pari na.", "Projector doesn't work.",
    "Projector kaj kore na.", "Please give more examples.", "No comments.", "you are an idiot",
]


def test_insights_report():
    rep = insights(COMMENTS)
    assert rep["flagged"] == 1
    assert rep["analysed"] == 8
    assert rep["sentiment"]["positive"] >= 3 and rep["sentiment"]["negative"] >= 3
    issue_ids = [t["theme"] for t in rep["topIssues"]]
    assert "pace" in issue_ids and "facilities" in issue_ids
    assert rep["summary"]["liked"] and rep["summary"]["improve"]
    joined = " ".join(s["text"] for s in rep["summary"]["liked"] + rep["summary"]["improve"])
    assert "idiot" not in joined
    assert rep["headline"].startswith("8 comments analysed")


def test_insights_empty():
    rep = insights([])
    assert rep["analysed"] == 0 and rep["summary"] == {"liked": [], "improve": []}


def test_keywords_cross_language():
    kws = [k["term"] for k in keywords(["Projector kaj kore na", "Projector doesn't work", "projector is broken"])]
    assert "projector" in kws


# ---------- accuracy floor (guards against regressions) ----------
def test_accuracy_floor(monkeypatch):
    import sys
    for flag, floor in (([], 0.90), (["--heldout"], 0.80)):
        monkeypatch.setattr(sys, "argv", ["evaluate.py", *flag])
        rows = evaluate.load()
        acc, _ = evaluate.scores([r["label"] for r in rows], [analyse(r["text"])["label"] for r in rows])
        assert acc >= floor, f"{flag or 'dev'} accuracy {acc:.2%} fell below {floor:.0%}"


# ---------- API ----------
client = TestClient(app)


def test_health_is_open():
    r = client.get("/health")
    assert r.status_code == 200 and r.json()["status"] == "ok"


def test_analyze_endpoint():
    body = {"comments": [{"id": "1", "field": "courseTeacherEval.comment", "text": "Sir onek valo poran"},
                         {"id": "2", "field": "academicFacilities.comment", "text": "lab er projector kaj kore na, shit"}]}
    r = client.post("/analyze", json=body)
    assert r.status_code == 200
    res = r.json()["results"]
    assert res[0]["sentiment"] == "positive"
    assert res[1]["sentiment"] == "negative" and res[1]["flagged"] and "s***" in res[1]["masked"]
    assert r.json()["overall"]["label"] in {"positive", "neutral", "negative"}


def test_api_key_required_when_configured(monkeypatch):
    monkeypatch.setenv("NLP_API_KEY", "secret-123")
    assert client.post("/analyze", json={"comments": []}).status_code == 401
    assert client.post("/analyze", json={"comments": []}, headers={"X-NLP-Key": "wrong"}).status_code == 401
    ok = client.post("/analyze", json={"comments": []}, headers={"X-NLP-Key": "secret-123"})
    assert ok.status_code == 200
    assert client.get("/health").status_code == 200


def test_insights_endpoint_accepts_strings_and_objects():
    r = client.post("/insights", json={"comments": ["Sir onek valo poran", {"text": "Projector kaj kore na"}]})
    assert r.status_code == 200 and r.json()["analysed"] == 2


def test_explain_endpoint():
    r = client.post("/explain", json={"text": "bujhte pari na"})
    assert r.status_code == 200
    assert r.json()["normalisedEnglish"] == "not_understand can"
    assert os.environ.get("NLP_API_KEY") in (None, "")
