"""Text normalisation shared by every analyser.

The key step is `to_english`: a comment written in English, Banglish (romanised
Bangla) or a mix of both is turned into an English token stream that the
sentiment model and the theme detector understand. Bangla word order puts the
negation after the verb ("bujhte pari na" = "can not understand"), so the
negation is moved in front of the word it negates.
"""
import re
import unicodedata
from dataclasses import dataclass, field

from sklearn.feature_extraction.text import ENGLISH_STOP_WORDS
from vaderSentiment.vaderSentiment import BOOSTER_DICT, NEGATE, SentimentIntensityAnalyzer

from . import lexicons as L

_DIGRAPHS = (("bh", "v"), ("kh", "k"), ("gh", "g"), ("ch", "c"), ("jh", "j"),
             ("th", "t"), ("dh", "d"), ("ph", "f"), ("sh", "s"))


def canon(word: str) -> str:
    """Canonical Banglish spelling: bhalo / valo / valoo -> valo, khub -> kub, hoy -> hoi."""
    w = word.lower()
    for a, b in _DIGRAPHS:
        w = w.replace(a, b)
    w = w.replace("z", "j").replace("y", "i")
    return re.sub(r"(.)\1+", r"\1", w)


# Lexicons keyed by canonical spelling (built once at import).
GLOSS = {}
for _k, _v in L.BANGLISH_GLOSS.items():
    GLOSS.setdefault(canon(_k), _v)
PRIORITY = {canon(w) for w in L.BANGLISH_PRIORITY}
MARKERS = {canon(w) for w in L.BANGLISH_MARKERS}
POST_NEG = {canon(w) for w in L.POST_NEGATORS}
EXIST_NEG = {canon(w) for w in L.EXISTENTIAL_NEGATORS}

# One shared VADER instance with the course-feedback lexicon added.
VADER = SentimentIntensityAnalyzer()
VADER.lexicon.update(L.DOMAIN_LEXICON)
LEXICON = VADER.lexicon

_EXTRA_ENGLISH = set("""
class classes lab labs exam exams teacher teachers course courses syllabus lecture lectures slide slides
projector equipment room rooms assignment assignments quiz quizzes marks question questions topic topics
practical practicals theory student students sir madam teaching teaches taught explains explain time
example examples notes note book books material materials method methods concept concepts
semester session sessional project projects lab-report report reports pace speed result results
""".split())
ENGLISH_WORDS = (set(LEXICON) | set(ENGLISH_STOP_WORDS) | set(BOOSTER_DICT) | set(NEGATE)
                 | _EXTRA_ENGLISH)

_SENT_SPLIT = re.compile(r"(?<=[.!?।])\s+|[\r\n]+|(?<=[.!?।])(?=[A-Za-zঀ-৿])")
_CLAUSE_SPLIT = re.compile(r"\s*(?:;|\bbut\b|\bhowever\b|\balthough\b|\bthough\b|\bwhereas\b|\bkintu\b|\btobe\b|কিন্তু)\s*",
                           re.IGNORECASE)
_TOKEN = re.compile(r"\S+")
_EDGE = re.compile(r"^([^\wঀ-৿*@$]*)(.*?)([^\wঀ-৿*]*)$", re.UNICODE)
_SUFFIX_NEG = ("nai", "nei", "na", "ni")
_BN_SUFFIXES = ("গুলো", "গুলি", "দের", "টা", "টি", "কে", "তে", "ের", "র", "ে")
_PARTICLES = ("gulo", "gula", "guli", "der", "er", "ta", "ti", "te", "ke", "ra", "i", "o", "e", "r")


def clean(text: str) -> str:
    text = unicodedata.normalize("NFKC", str(text or ""))
    text = re.sub(r"https?://\S+", " ", text).replace("\u0964", ".")
    text = re.sub(r"\[(?:email|phone|roll|name) hidden\]", " ", text)   # placeholders from the website
    return re.sub(r"[ \t]+", " ", text).strip()


def sentences(text: str):
    out = []
    for part in _SENT_SPLIT.split(clean(text)):
        part = part.strip(" -•*")
        if part:
            out.append(part)
    return out


def clauses(sentence: str):
    return [c.strip(" ,") for c in _CLAUSE_SPLIT.split(sentence) if c and c.strip(" ,")]


def has_valence(word: str) -> bool:
    return LEXICON.get(word.lower(), 0.0) != 0.0


@dataclass
class Normalised:
    english: str                       # English token stream fed to VADER
    tokens: list = field(default_factory=list)   # lowercase glossed tokens (for themes / TF-IDF)
    banglish: int = 0                  # words recognised as Banglish
    english_words: int = 0             # words recognised as English
    bangla_script: int = 0             # words in Bangla script

    @property
    def language(self) -> str:
        bn = self.banglish + self.bangla_script
        total = bn + self.english_words
        if total == 0:
            return "unknown"
        if self.bangla_script > self.banglish and self.bangla_script / total >= 0.5:
            return "bn"
        share = bn / total
        if share >= 0.5:
            return "banglish"
        if share >= 0.2:
            return "mixed"
        return "en"


def _gloss_word(core: str, norm: Normalised):
    """Return (gloss, negator) for one word without surrounding punctuation."""
    if not core:
        return core, None
    if core in L.BANGLA_POST_NEGATORS:
        norm.bangla_script += 1
        return "", L.BANGLA_POST_NEGATORS[core]
    if re.search(r"[ঀ-৿]", core):
        norm.bangla_script += 1
        gloss = L.BANGLA_SCRIPT_GLOSS.get(core)
        if gloss is None:   # case endings: ক্লাসে, ল্যাবের, স্যারকে
            for suf in _BN_SUFFIXES:
                if core.endswith(suf) and core[: -len(suf)] in L.BANGLA_SCRIPT_GLOSS:
                    return L.BANGLA_SCRIPT_GLOSS[core[: -len(suf)]], None
        if gloss is None:   # Bangla word with a negative suffix, e.g. "বুঝিনা"
            for neg_bn, neg in L.BANGLA_POST_NEGATORS.items():
                if core.endswith(neg_bn) and core[: -len(neg_bn)] in L.BANGLA_SCRIPT_GLOSS:
                    return L.BANGLA_SCRIPT_GLOSS[core[: -len(neg_bn)]], neg
            return core, None
        return gloss, None

    low = core.lower()
    c = canon(low)
    english = low in ENGLISH_WORDS or low.replace("'", "") in ENGLISH_WORDS
    if c in POST_NEG and (low not in ENGLISH_WORDS or c in PRIORITY):
        norm.banglish += 1
        return "", c
    if english and c not in PRIORITY:
        norm.english_words += 1
        return core, None
    if c in GLOSS:
        norm.banglish += 1
        return GLOSS[c], None
    for suf in _SUFFIX_NEG:                       # bujhina, parina, valona, korini
        stem = c[: -len(suf)]
        if c.endswith(suf) and len(stem) >= 2 and stem in GLOSS and GLOSS[stem]:
            norm.banglish += 1
            return GLOSS[stem], suf
    for suf in _PARTICLES:                        # classgula, labe, valoi, sirke
        stem = c[: -len(suf)]
        if c.endswith(suf) and len(stem) >= 3:
            if stem in GLOSS:
                norm.banglish += 1
                return GLOSS[stem], None
            raw_stem = low[: -len(suf)]
            if raw_stem in _EXTRA_ENGLISH:
                norm.english_words += 1
                return raw_stem, None
    if english:
        norm.english_words += 1
    return core, None


def _apply_post_negation(items):
    """items: list of [word, negator|None, punctuation]. Moves Banglish negation in front of
    the word it negates ("valo na" -> "not good")."""
    out = []
    for word, neg, punct in items:
        if word:
            out.append(word)
        if not neg:
            continue
        _negate_last(out, neg)
        if punct:
            if out:
                out[-1] += punct
            else:
                out.append(punct)
    return out


def _negate_last(out, neg):
        # look back (max 3 words, same clause) for the word the negator applies to
        target = None
        for k in range(len(out) - 1, max(-1, len(out) - 4), -1):
            w = out[k]
            if w in {",", ";", "but", "and"} or w.endswith((",", ";", ".")):
                break
            if has_valence(w.strip(".,!?")):
                target = k
                break
        if target is not None:
            out[target] = negate_word(out[target])
        elif neg in EXIST_NEG:
            out.append("lacking")
        else:
            out.append("notdone")


def negate_word(word: str) -> str:
    """'good,' -> 'not_good,' with its own lexicon entry (valence flipped and damped like VADER's
    N_SCALAR). A fused token keeps the negation from leaking onto the next words."""
    m = re.match(r"^(.*?)([.,!?;:]*)$", word)
    core, punct = m.group(1), m.group(2)
    key = "not_" + core.lower()
    if key not in LEXICON:
        LEXICON[key] = round(LEXICON.get(core.lower(), 0.0) * -0.74, 3)
    return key + punct


def _too_rule(words):
    """'too <neutral word>' is a complaint ('too fast', 'too long'); 'too <negative>' intensifies."""
    out = list(words)
    for i, w in enumerate(out[:-1]):
        if w.lower() != "too":
            continue
        nxt = out[i + 1].lower().strip(".,!?")
        if not nxt.isalpha() or nxt in ENGLISH_STOP_WORDS:
            continue
        val = LEXICON.get(nxt, 0.0)
        if val == 0.0:
            out[i] = "excessively"
        elif val < 0:
            out[i] = "very"
    return out


def to_english(text: str) -> Normalised:
    norm = Normalised(english="")
    raw = clean(text)
    # language is measured on the words as written, before any phrase is rewritten
    for tok in _TOKEN.findall(raw):
        m = _EDGE.match(tok)
        _gloss_word(m.group(2) if m else tok, norm)
    counter = Normalised(english="")
    for pattern, repl in L.BANGLISH_PHRASES:
        raw = re.sub(pattern, repl, raw, flags=re.IGNORECASE)

    items = []
    for tok in _TOKEN.findall(raw):
        m = _EDGE.match(tok)
        pre, core, post = (m.group(1), m.group(2), m.group(3)) if m else ("", tok, "")
        gloss, neg = _gloss_word(core, counter)
        if neg:
            items.append([f"{pre}{gloss}" if gloss else pre.strip(), neg, post])
        else:
            items.append([f"{pre}{gloss}{post}" if gloss else (pre + post).strip(), None, ""])

    words = _apply_post_negation(items)
    english = " ".join(w for w in words if w)
    for pattern, repl in L.ENGLISH_PHRASES:
        english = re.sub(pattern, repl, english, flags=re.IGNORECASE)
    words = _too_rule(english.split())
    norm.english = " ".join(words)
    norm.tokens = [t for t in (re.sub(r"[^\w'-]", "", w.lower()) for w in words) if t]
    return norm
