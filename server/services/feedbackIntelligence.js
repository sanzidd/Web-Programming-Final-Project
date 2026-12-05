/**
 * Feedback Intelligence: connects stored feedback with the Python NLP service.
 *
 *  - analyzeFeedback(id): sentiment, themes and abuse check for every comment of one
 *    submission. Abusive words are masked in place (originals kept in nlp.originals,
 *    which is never returned by queries); the overall label goes to feedback.sentiment.
 *  - queueAnalysis(id): runs analyzeFeedback in the background (never blocks a request).
 *  - analyzePending(): retries submissions that could not be analysed yet.
 *  - buildInsights(feedbacks): course / department level report. Uses the live service
 *    when reachable, otherwise falls back to the results already stored in MongoDB.
 */
const Feedback = require('../models/Feedback');
const NlpInsight = require('../models/NlpInsight');
const nlp = require('./nlpClient');
const { feedbackAverage } = require('../utils/feedbackScores');

const MAX_ATTEMPTS = 5;
const THEME_LABELS = {
  teaching: 'Teaching & explanation', pace: 'Pace of teaching', content: 'Course content & syllabus',
  materials: 'Study materials', assessment: 'Exams & assessment', lab: 'Lab & practical work',
  facilities: 'Classroom & facilities', punctuality: 'Punctuality & regularity',
  support: 'Teacher support & behaviour', workload: 'Workload & assignments',
};

/** Every non-empty comment of a feedback, with the path of the field it lives in. */
function collectComments(f) {
  const out = [];
  const push = (field, text) => {
    if (typeof text !== 'string') return;
    const t = text.trim();
    if (t && t.toLowerCase() !== 'no comments') out.push({ field, text: t });
  };
  push('courseContentOrg.comment', f.courseContentOrg?.comment);
  (f.coFeedback || []).forEach((c, i) => push(`coFeedback.${i}.comment`, c?.comment));
  push('academicFacilities.comment', f.academicFacilities?.comment);
  push('courseTeacherEval.comment', f.courseTeacherEval?.comment);
  (f.customSections || []).forEach((s, i) => push(`customSections.${i}.comment`, s?.comment));
  push('teachingLearning.comment', f.teachingLearning?.comment);
  push('overallComment', f.overallComment);
  push('commentsAndSuggestions', f.commentsAndSuggestions);
  return out;
}

/** Ratings and comment disagree strongly (e.g. all 5s with an angry comment). */
function isMismatch(f, overall) {
  if (!overall) return false;
  const avg = feedbackAverage(f);
  if (avg === null) return false;
  return (avg >= 4 && overall.label === 'negative' && overall.score <= -0.3) ||
    (avg <= 2 && overall.label === 'positive' && overall.score >= 0.3);
}

async function analyzeFeedback(id) {
  const fb = await Feedback.findById(id).select('+nlp.originals').lean();
  if (!fb) return null;

  // Re-analysis works on the original wording, then masks again if still needed.
  const originals = new Map((fb.nlp?.originals || []).map(o => [o.field, o.text]));
  const comments = collectComments(fb).map(c => ({ ...c, text: originals.get(c.field) ?? c.text }));
  const now = new Date();

  if (comments.length === 0) {
    await Feedback.updateOne({ _id: fb._id }, {
      $set: { sentiment: null, 'nlp.status': 'no_text', 'nlp.analyzedAt': now, 'nlp.comments': [],
        'nlp.flagged': false, 'nlp.mismatch': false },
    });
    return { status: 'no_text' };
  }

  let result;
  try {
    result = await nlp.analyze(comments.map(c => ({ id: c.field, field: c.field, text: c.text })));
  } catch (err) {
    const attempts = (fb.nlp?.attempts || 0) + 1;
    await Feedback.updateOne({ _id: fb._id }, {
      $set: { 'nlp.status': attempts >= MAX_ATTEMPTS ? 'failed' : 'pending', 'nlp.lastError': err.message,
        'nlp.attempts': attempts },
    });
    throw err;
  }

  const set = {};
  const keptOriginals = [];
  const perComment = result.results.map((r, i) => {
    const field = comments[i].field;
    if (r.flagged && r.masked) {
      set[field] = r.masked;
      keptOriginals.push({ field, text: comments[i].text });
    } else if (originals.has(field)) {
      set[field] = comments[i].text;       // no longer considered abusive: restore
    }
    return {
      field, sentiment: r.sentiment, score: r.score, language: r.language, suggestion: r.suggestion,
      trivial: Boolean(r.trivial), themes: r.themes || [], flagged: Boolean(r.flagged),
      categories: r.categories || [],
    };
  });

  const scored = perComment.filter(c => !c.trivial);
  const themeIds = [...new Set(perComment.flatMap(c => c.themes.map(t => t.theme)))];
  const flaggedCount = perComment.filter(c => c.flagged).length;
  Object.assign(set, {
    sentiment: result.overall ? result.overall.label : null,
    'nlp.status': 'done',
    'nlp.analyzedAt': now,
    'nlp.version': result.version,
    'nlp.score': result.overall ? result.overall.score : null,
    'nlp.languages': [...new Set(scored.map(c => c.language).filter(l => l && l !== 'unknown'))],
    'nlp.themes': themeIds,
    'nlp.flagged': flaggedCount > 0,
    'nlp.flaggedCount': flaggedCount,
    'nlp.suggestion': perComment.some(c => c.suggestion),
    'nlp.mismatch': isMismatch(fb, result.overall),
    'nlp.comments': perComment,
    'nlp.originals': keptOriginals,
    'nlp.lastError': null,
    'nlp.attempts': (fb.nlp?.attempts || 0) + 1,
  });
  await Feedback.updateOne({ _id: fb._id }, { $set: set });
  return { status: 'done', sentiment: set.sentiment, flagged: flaggedCount };
}

// ── background queue (2 at a time, de-duplicated) ──
const queue = [];
const queued = new Set();
let running = 0;
const CONCURRENCY = 2;

function pump() {
  while (running < CONCURRENCY && queue.length > 0) {
    const id = queue.shift();
    running++;
    analyzeFeedback(id)
      .catch(err => console.warn(`[NLP] feedback ${id} not analysed yet: ${err.message}`))
      .finally(() => { running--; queued.delete(id); pump(); });
  }
}

function queueAnalysis(id) {
  if (!nlp.isConfigured() || !id) return false;
  const key = String(id);
  if (queued.has(key)) return false;
  queued.add(key);
  queue.push(key);
  setImmediate(pump);
  return true;
}

const PENDING_FILTER = {
  $or: [
    { 'nlp.status': { $exists: false } },
    { 'nlp.status': 'pending' },
    { 'nlp.status': null },
  ],
};

async function analyzePending({ filter = {}, limit = 300 } = {}) {
  if (!nlp.isConfigured()) return 0;
  const docs = await Feedback.find({ $and: [filter, PENDING_FILTER] }).select('_id').sort({ createdAt: -1 })
    .limit(limit).lean();
  let n = 0;
  docs.forEach(d => { if (queueAnalysis(d._id)) n++; });
  return n;
}

async function reanalyzeAll({ filter = {}, limit = 5000 } = {}) {
  if (!nlp.isConfigured()) return 0;
  await Feedback.updateMany(filter, { $set: { 'nlp.status': 'pending', 'nlp.attempts': 0 } });
  return analyzePending({ filter, limit });
}

// ── insights ──
const cache = new Map();
const CACHE_TTL_MS = 10 * 60 * 1000;

function cacheKey(scope, feedbacks) {
  const latest = feedbacks.reduce((m, f) => Math.max(m, new Date(f.updatedAt || f.createdAt || 0).getTime()), 0);
  return `${scope}|${feedbacks.length}|${latest}`;
}

/** Figures that come straight from MongoDB (no NLP call needed). */
function storedStats(feedbacks) {
  const status = { done: 0, pending: 0, failed: 0, no_text: 0 };
  let straightLined = 0; let mismatch = 0; let flagged = 0; let piiRedacted = 0; let withComments = 0;
  const sentiment = { positive: 0, neutral: 0, negative: 0 };
  const themeStats = {};
  const languages = {};
  feedbacks.forEach(f => {
    const st = f.nlp?.status || 'pending';
    status[st] = (status[st] || 0) + 1;
    if (f.quality?.straightLined) straightLined++;
    if (f.quality?.piiRedacted) piiRedacted += f.quality.piiRedacted;
    if (f.nlp?.mismatch) mismatch++;
    if (f.nlp?.flagged) flagged += f.nlp.flaggedCount || 1;
    if (collectComments(f).length > 0) withComments++;
    (f.nlp?.comments || []).forEach(c => {
      if (c.flagged || c.trivial) return;
      if (c.sentiment) sentiment[c.sentiment]++;
      if (c.language && c.language !== 'unknown') languages[c.language] = (languages[c.language] || 0) + 1;
      (c.themes || []).forEach(t => {
        const s = themeStats[t.theme] || (themeStats[t.theme] = {
          theme: t.theme, label: THEME_LABELS[t.theme] || t.label || t.theme,
          mentions: 0, positive: 0, neutral: 0, negative: 0,
        });
        s.mentions++;
        s[t.sentiment] = (s[t.sentiment] || 0) + 1;
      });
    });
  });
  return { status, straightLined, mismatch, flagged, piiRedacted, withComments, sentiment, themeStats, languages };
}

function fromStored(stats) {
  const themes = Object.values(stats.themeStats).sort((a, b) => b.mentions - a.mentions);
  const n = stats.sentiment.positive + stats.sentiment.neutral + stats.sentiment.negative;
  return {
    analysed: n,
    flagged: stats.flagged,
    sentiment: { ...stats.sentiment, average: null, label: null },
    languages: stats.languages,
    themes,
    topIssues: themes.filter(t => t.negative > 0).sort((a, b) => b.negative - a.negative).slice(0, 5),
    strengths: themes.filter(t => t.positive > 0).sort((a, b) => b.positive - a.positive).slice(0, 5),
    summary: null,
    keywords: [],
    headline: n ? `${n} comment${n === 1 ? '' : 's'} analysed so far.` : 'No analysed comments yet.',
  };
}

async function buildInsights(feedbacks, scope) {
  const stats = storedStats(feedbacks);
  const quality = {
    responses: feedbacks.length,
    withComments: stats.withComments,
    straightLined: stats.straightLined,
    mismatch: stats.mismatch,
    flagged: stats.flagged,
    piiRedacted: stats.piiRedacted,
    analysis: stats.status,
  };
  const base = { configured: nlp.isConfigured(), quality, generatedAt: new Date() };

  if (!nlp.isConfigured()) return { ...base, source: 'stored', ...fromStored(stats) };

  // Retry anything that was not analysed yet (in the background).
  const pendingIds = feedbacks.filter(f => !f.nlp?.status || f.nlp.status === 'pending').map(f => f._id);
  pendingIds.slice(0, 100).forEach(queueAnalysis);

  const key = cacheKey(scope, feedbacks);
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) return { ...base, ...hit.data, source: 'live', cached: true };
  if (pendingIds.length === 0) {
    // Nothing changed since the last saved report: reuse it (no NLP call needed).
    const saved = await NlpInsight.findOne({ scope, key }).lean().catch(() => null);
    if (saved) {
      cache.set(key, { at: Date.now(), data: saved.data });
      return { ...base, ...saved.data, flagged: stats.flagged, source: 'live', cached: true };
    }
  }

  // Newest comments first; abusive ones are left out of the summary.
  const texts = [];
  [...feedbacks].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)).forEach(f => {
    const flaggedFields = new Set((f.nlp?.comments || []).filter(c => c.flagged).map(c => c.field));
    collectComments(f).forEach(c => { if (!flaggedFields.has(c.field)) texts.push(c.text); });
  });

  try {
    const data = await nlp.insights(texts.slice(0, 3000));
    data.flagged = stats.flagged;
    cache.set(key, { at: Date.now(), data });
    if (cache.size > 200) cache.delete(cache.keys().next().value);
    NlpInsight.updateOne({ scope }, { $set: { key, data } }, { upsert: true })
      .catch(err => console.warn('[NLP] could not save insights:', err.message));
    return { ...base, ...data, source: 'live' };
  } catch (err) {
    // Service asleep or down: show the last saved report if there is one, else stored figures.
    const saved = await NlpInsight.findOne({ scope }).lean().catch(() => null);
    if (saved) {
      return { ...base, ...saved.data, flagged: stats.flagged, source: 'saved', savedAt: saved.updatedAt,
        serviceError: err.message };
    }
    return { ...base, source: 'stored', serviceError: err.message, ...fromStored(stats) };
  }
}

module.exports = {
  collectComments,
  analyzeFeedback,
  queueAnalysis,
  analyzePending,
  reanalyzeAll,
  buildInsights,
  THEME_LABELS,
};
