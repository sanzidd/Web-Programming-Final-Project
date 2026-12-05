# Feedback Intelligence (NLP service)

A small Python service that reads the written comments students leave in the feedback form and turns them into something a teacher can act on. It handles English, Banglish (Bangla written in English letters) and basic Bangla script.

For every comment it gives:

| Output | Example |
|---|---|
| Sentiment (positive / neutral / negative, score −1…+1) | `"Onek fast poray, bujhte pari na."` → negative |
| Themes (aspect-based sentiment) | `"Sir teaches well but the projector doesn't work"` → Teaching: positive, Facilities: negative |
| Language | en, banglish, mixed, bn |
| Suggestion flag | `"Aro practical class dorkar"` → suggestion |
| Abusive-language check with masking | `"bullshit"` → `"b*******"` |

For a whole course (or department) it gives a one-line headline, the sentiment split, the top issues and strengths by theme, an extractive summary ("what students liked" / "what to improve"), and frequent terms.

The Express backend calls this service. Browsers never call it directly.

## How it works

```
comment ──► clean ──► Banglish → English normalisation ──► VADER + course-feedback lexicon ──► sentiment
                         │                                                     │
                         └──► theme taxonomy (per clause) ─────────────────────┴──► aspect sentiment
all comments ──► sentences ──► TF-IDF vectors ──► centrality + MMR ──► extractive summary
```

1. **Normalisation** (`app/text.py`)
   - Banglish spellings vary a lot, so words are first reduced to a canonical form: `bhalo / valo / valoo → valo`, `khub → kub`.
   - A lexicon of about 300 Banglish words then maps each word to English: `valo → good`, `porikkha → exam`, `jontropati → equipment`.
   - Bangla puts the negation *after* the verb: "bujhte pari na" means "cannot understand". The negator is moved onto the word it negates (`not_understand`). This is a fused token, so the negation does not leak onto later words.
   - Banglish conditionals such as "dile valo hoy" ("would be good if …") are recognised as suggestions.
2. **Sentiment** (`app/sentiment.py`)
   - The core is [VADER](https://github.com/cjhutto/vaderSentiment), a lexicon-and-rule sentiment model.
   - It is extended with course-feedback words and phrases such as "punctual", "out of syllabus", "too fast", "needs improvement" and "reads the slides".
   - The usual ±0.05 cut-offs on the compound score give the label.
3. **Themes** (`app/themes.py`)
   - There are 10 themes: teaching, pace, content, materials, assessment, lab, facilities, punctuality, teacher support and workload.
   - Each sentence is split into clauses at "but / kintu / tobe / however".
   - Each clause gets its own sentiment, so one comment can praise the teaching and criticise the lab at the same time.
4. **Summary** (`app/summary.py`)
   - Sentences are turned into TF-IDF vectors of their normalised English words, so "sir valo bujhay" and "sir explains well" end up close together.
   - The most central sentences are picked with Maximal Marginal Relevance (MMR) to avoid repeating the same point.
   - "+N similar" counts the sentences that make the same point.
   - No text is generated: every summary line is a real student sentence.
5. **Moderation** (`app/moderation.py`)
   - A lexicon of English and Banglish abusive words.
   - It catches disguised spellings: `sh1t`, `fuuuck`, `f**k` and `f u c k`.

### Why rules and lexicons instead of a trained model?

There is no public labelled dataset of Banglish course feedback. A lexicon-and-rule model:

- needs no training data;
- runs in milliseconds on the free hosting tier;
- can explain every decision (`POST /explain` shows each step).

## Accuracy

Two hand-labelled sets of course-feedback comments are in `data/`:

- **Development set:** 112 comments. The rules were tuned on it.
- **Held-out set:** 60 comments, written separately and **never tuned on**. Its result is the honest one.

```
.venv/bin/python evaluate.py              # development set
.venv/bin/python evaluate.py --heldout    # held-out set
```

| Set | Plain VADER | This service |
|---|---|---|
| Development (112): all | 46.4% | 98.2% |
| **Held-out (60): all** | **45.0%** | **85.0%** (macro-F1 0.83) |
| Held-out: Banglish (20) | 25.0% | 90.0% |
| Held-out: mixed (10) | 50.0% | 100% |
| Held-out: English (25) | 64.0% | 72.0% |

Known weak spots:

- **Sarcasm.**
- **Praise without sentiment words.** For example, "answers our questions patiently even after class".
- **Banglish negation placed after an adverb.** For example, "number dey na thik moto".

## Run locally

```bash
cd nlp-service
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt -r requirements-dev.txt
.venv/bin/python -m pytest -q                      # 47 tests
NLP_API_KEY=dev-key .venv/bin/uvicorn app.main:app --port 8000
```

Then start the Express server with:

```env
NLP_SERVICE_URL=http://127.0.0.1:8000
NLP_API_KEY=dev-key
```

## API

All endpoints except `/health` require the header `X-NLP-Key: <NLP_API_KEY>` when `NLP_API_KEY` is set.

| Method | Path | Body | Purpose |
|---|---|---|---|
| GET | `/health` | – | Status, version, lexicon sizes |
| POST | `/analyze` | `{"comments":[{"id","field","text"}]}` (max 200) | Per-comment analysis for one submission |
| POST | `/insights` | `{"comments":["text", ...], "k":3}` (max 5000) | Course or department report |
| POST | `/explain` | `{"text": "..."}` | Every step for one comment (for demonstrations) |

Interactive docs: `http://127.0.0.1:8000/docs`.

## Deploy on Render (free plan)

1. In Render, create a **New → Web Service** from this repository with these settings:

   | Setting | Value |
   |---|---|
   | Root Directory | `nlp-service` |
   | Runtime | Python 3 |
   | Build Command | `pip install -r requirements.txt` |
   | Start Command | `uvicorn app.main:app --host 0.0.0.0 --port $PORT` |
   | Environment | `PYTHON_VERSION=3.13.1`, `NLP_API_KEY=<a long random string>` |

2. On the existing **backend** service, add these environment variables and redeploy:
   - `NLP_SERVICE_URL=https://<your-nlp-service>.onrender.com`
   - `NLP_API_KEY=<the same string>`

What happens once it is running:

- **New feedback** is analysed in the background a few seconds after it is submitted.
- **Older feedback** is analysed automatically when the backend starts. The admin can also press **Analyse waiting** on the dashboard.
- **When the service sleeps:** Render's free plan puts a service to sleep after 15 idle minutes, and waking it takes up to about a minute. Meanwhile the website shows the last saved report, retries automatically, and analyses any waiting feedback when the service is back. Students are never kept waiting.
- **No keep-alive ping:** do not add one for this service. The free plan's 750 instance-hours per month already go to keeping the backend awake.

## Privacy

- **Before storage:** the backend removes e-mail addresses, phone numbers, roll numbers and self-introductions ("my name is …", "amar nam …") *before* a comment is saved, so they never reach the database or this service.
- **Abusive comments:** they are masked in every teacher view and report. The original wording is kept in a field that is never returned by the API, so the comment can be re-checked when the word lists improve.
