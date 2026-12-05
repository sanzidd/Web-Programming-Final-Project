"""Theme (aspect) detection and aspect-based sentiment.

Each comment is split into sentences and clauses ("..., but ..."). Every clause is
matched against a small course-feedback taxonomy using its English-normalised
words, so Banglish words like "porikkha" (exam) or "jontropati" (equipment)
are found too. The clause's own sentiment becomes the sentiment for that theme.
"""
from .sentiment import analyse, label_for
from .text import clauses, sentences

# id, label, keywords ("word*" = prefix match, otherwise exact word or its plural)
THEMES = [
    ("teaching", "Teaching & explanation", [
        "explain*", "explanation*", "lecture*", "teach", "teaches", "teaching", "taught", "method*",
        "clear", "clearly", "clarity", "unclear", "understand*", "understood", "concept*", "example*",
        "delivery", "deliver*", "presentation*", "illustrat*", "doubt*", "confus*", "boring", "interesting",
        "engaging", "monotonous", "interactive", "over_head", "properly", "learn*", "studies", "study"]),
    ("pace", "Pace of teaching", [
        "fast", "faster", "quick*", "slow*", "speed*", "pace", "paced", "rush*", "hurr*", "too_fast",
        "rapid*"]),
    ("content", "Course content & syllabus", [
        "syllabus*", "content*", "topic*", "chapter*", "curriculum*", "theory", "theoretical", "outline*",
        "relevant", "irrelevant", "relevance", "industry", "update*", "out_of_syllabus"]),
    ("materials", "Study materials", [
        "slide*", "note", "notes", "book", "books", "pdf*", "material*", "resource*", "reference*",
        "handout*", "sheet*", "textbook*"]),
    ("assessment", "Exams & assessment", [
        "exam", "exams", "examination*", "test", "tests", "ct", "cts", "quiz*", "question", "questions",
        "mark", "marks", "marking", "grade*", "grading", "result*", "viva", "evaluat*", "assessment*",
        "scripts", "unfair", "biased", "partial", "out_of_syllabus"]),
    ("lab", "Lab & practical work", [
        "lab", "labs", "laboratory", "practical*", "experiment*", "hands-on", "sessional*", "simulation*",
        "kit", "kits", "project", "projects", "hardware", "implementation*", "software*"]),
    ("facilities", "Classroom & facilities", [
        "projector*", "ac", "fan", "fans", "room", "rooms", "classroom*", "seat*", "bench*", "light",
        "lights", "lighting", "sound", "mic", "microphone*", "internet", "wifi", "wi-fi", "equipment*",
        "library", "computer*", "pc", "pcs", "board", "whiteboard*", "marker*", "crowded", "overcrowded",
        "noisy", "noise", "infrastructure", "facilit*", "electricity", "not_working", "broken", "furniture",
        "toilet*", "washroom*"]),
    ("punctuality", "Punctuality & regularity", [
        "late", "punctual*", "regular", "regularly", "irregular*", "absent*", "cancel*", "makeup",
        "make-up", "schedule*", "routine*", "on_time"]),
    ("support", "Teacher support & behaviour", [
        "helpful", "help", "helps", "helped", "friendly", "rude*", "behavio*", "support*", "approachable",
        "respect*", "cooperat*", "attitude*", "polite*", "patient*", "angry", "anger", "angrily", "strict*",
        "consult*", "counsel*", "kind", "caring", "care", "motivat*", "encourag*", "sincere", "sincerity",
        "dedicated", "neglect", "negligence", "lovingly"]),
    ("workload", "Workload & assignments", [
        "assignment*", "homework*", "workload*", "pressure*", "deadline*", "report", "reports", "load",
        "burden*", "overloaded"]),
]
THEME_LABELS = {tid: label for tid, label, _ in THEMES}
# A clause with no specific theme that talks about the teacher, the class or the course as a whole.
_FALLBACK = {"teacher": "teaching", "teachers": "teaching", "sir": "teaching", "madam": "teaching",
             "class": "teaching", "classes": "teaching", "course": "content", "courses": "content",
             "subject": "content"}

_EXACT, _PREFIX = {}, []
for _tid, _label, _words in THEMES:
    for _w in _words:
        if _w.endswith("*"):
            _PREFIX.append((_w[:-1], _tid))
        else:
            _EXACT.setdefault(_w, set()).add(_tid)


def themes_in(tokens) -> list:
    found = _match(tokens)
    if not found:
        for tok in tokens:
            tid = _FALLBACK.get(tok.lower())
            if tid and tid not in found:
                found.append(tid)
    return found


def _match(tokens) -> list:
    found = []
    for tok in tokens:
        tok = tok.lower().strip("'-")
        if tok.startswith("not_"):
            tok = tok[4:]
        if tok.endswith("'s"):
            tok = tok[:-2]
        hits = set(_EXACT.get(tok, ()))
        if tok.endswith("s"):
            hits |= _EXACT.get(tok[:-1], set())
        for prefix, tid in _PREFIX:
            if tok.startswith(prefix):
                hits.add(tid)
        for tid in hits:
            if tid not in found:
                found.append(tid)
    return found


def aspects(text: str) -> list:
    """[{theme, label, sentiment, score}] for one comment (one entry per theme)."""
    per_theme = {}
    for sent in sentences(text):
        sent_score = None
        for clause in clauses(sent):
            res = analyse(clause)
            if res["trivial"]:
                continue
            found = themes_in(res["tokens"])
            if not found:
                continue
            score = res["score"]
            if abs(score) < 0.05:          # neutral clause: fall back to the whole sentence
                if sent_score is None:
                    sent_score = analyse(sent)["score"]
                score = sent_score
            for tid in found:
                per_theme.setdefault(tid, []).append(score)
    out = []
    for tid, scores in per_theme.items():
        avg = sum(scores) / len(scores)
        out.append({"theme": tid, "label": THEME_LABELS[tid], "sentiment": label_for(avg),
                    "score": round(avg, 4)})
    return out
