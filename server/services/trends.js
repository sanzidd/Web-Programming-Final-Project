/**
 * Early-warning trends.
 *
 * Feedback is grouped into terms (half-years: Jan–Jun and Jul–Dec) and compared with the
 * previous term of the same course and teacher. An alert is raised only when a change is
 * both large enough to matter and unlikely to be chance:
 *
 *  - ratings:     Welch's t-test on the per-student average rating (p < 0.05, change >= 0.4)
 *  - proportions: Fisher's exact test on the share of negative comments or of students
 *                 raising a theme (p < 0.05, change >= 15 percentage points)
 *
 * Some alerts need no history and work from the first term ("widespread issue",
 * "low rating"). "You said, we did" actions marked as done are checked too: did
 * complaints about that theme fall after the change?
 */
const { feedbackAverage, aggregateScores } = require('../utils/feedbackScores');
const { welchTest, fisherExact } = require('../utils/stats');
const { THEME_LABELS } = require('./feedbackIntelligence');

const MIN_RESPONSES = 5;     // per term, before ratings are compared
const MIN_COMMENTED = 6;     // per term, before comment shares are compared
const MIN_AFTER_ACTION = 5;  // commented responses needed after a change before judging it
const ALPHA = 0.05;
const STALE_MS = 365 * 24 * 3600 * 1000;  // ignore courses with no feedback in the last year
const SEVERITY_ORDER = { high: 0, medium: 1, positive: 2 };

const round2 = (v) => Math.round(v * 100) / 100;
const pct = (v) => Math.round(v * 100);
const themeLabel = (t) => THEME_LABELS[t] || t;
const fmtP = (p) => (p < 0.001 ? 'p < 0.001' : `p = ${p.toFixed(3)}`);
const fmtDate = (d) => new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

/** Half-year term of a date: { key: '2026-2', label: 'Jul–Dec 2026' }. */
function termOf(date) {
  const d = new Date(date);
  const year = d.getFullYear();
  const half = d.getMonth() < 6 ? 1 : 2;
  return { key: `${year}-${half}`, label: `${half === 1 ? 'Jan–Jun' : 'Jul–Dec'} ${year}` };
}

/** What the trends need from one feedback document. */
function featuresOf(f) {
  const negThemes = new Set();
  let commented = false;
  if (f.nlp?.status === 'done') {
    (f.nlp.comments || []).forEach(c => {
      if (c.trivial || c.flagged) return;
      commented = true;
      (c.themes || []).forEach(t => { if (t.sentiment === 'negative') negThemes.add(t.theme); });
    });
  }
  return { at: new Date(f.createdAt), avg: feedbackAverage(f), sentiment: f.sentiment || null, negThemes, commented };
}

function summarise(feedbacks) {
  const items = feedbacks.map(featuresOf);
  const ratings = items.map(i => i.avg).filter(v => v !== null && v !== undefined);
  const sentiment = { positive: 0, neutral: 0, negative: 0 };
  items.forEach(i => { if (i.sentiment) sentiment[i.sentiment]++; });
  const sentimentN = sentiment.positive + sentiment.neutral + sentiment.negative;
  const commented = items.filter(i => i.commented);
  const themeNeg = {};
  commented.forEach(i => i.negThemes.forEach(t => { themeNeg[t] = (themeNeg[t] || 0) + 1; }));
  const agg = aggregateScores(feedbacks);
  return {
    responses: feedbacks.length,
    ratings,
    avgRating: agg.avgRating,
    avgCourseTeacher: agg.avgCourseTeacher,
    avgFacilities: agg.avgFacilities,
    sentiment,
    sentimentN,
    negativeShare: sentimentN ? sentiment.negative / sentimentN : null,
    commented: commented.length,
    themeNeg,
  };
}

/** Feedback grouped by term, oldest first. Each term keeps its documents in `docs`. */
function groupByTerm(feedbacks) {
  const map = new Map();
  feedbacks.forEach(f => {
    const t = termOf(f.createdAt);
    if (!map.has(t.key)) map.set(t.key, { ...t, docs: [] });
    map.get(t.key).docs.push(f);
  });
  return [...map.values()].sort((a, b) => a.key.localeCompare(b.key))
    .map(t => ({ ...t, stats: summarise(t.docs) }));
}

/** Term-by-term figures for charts (no raw documents). */
function termSeries(feedbacks) {
  return groupByTerm(feedbacks).map(({ key, label, stats: s }) => ({
    key,
    label,
    responses: s.responses,
    avgRating: s.avgRating,
    avgCourseTeacher: s.avgCourseTeacher,
    avgFacilities: s.avgFacilities,
    commented: s.commented,
    sentiment: s.sentiment,
    negativeShare: s.negativeShare === null ? null : pct(s.negativeShare),
    topIssues: Object.entries(s.themeNeg).sort((a, b) => b[1] - a[1]).slice(0, 3)
      .map(([theme, count]) => ({ theme, label: themeLabel(theme), count, share: s.commented ? pct(count / s.commented) : 0 })),
  }));
}

/**
 * Did complaints about the action's theme fall after it was marked as done?
 * Compares the share of commenting students who raised the theme negatively in the year
 * before the change with the share since.
 */
function actionEffect(action, feedbacks) {
  if (action.status !== 'done' || !action.doneAt || !action.theme || action.theme === 'other') return null;
  const doneAt = new Date(action.doneAt).getTime();
  const side = (keep) => {
    const items = feedbacks.map(featuresOf).filter(i => i.commented && keep(i.at.getTime()));
    const k = items.filter(i => i.negThemes.has(action.theme)).length;
    return { n: items.length, k, share: items.length ? pct(k / items.length) : 0 };
  };
  const before = side(t => t < doneAt && t >= doneAt - STALE_MS);
  const after = side(t => t > doneAt);
  const p = before.n && after.n ? fisherExact(before.k, before.n, after.k, after.n) : 1;
  let verdict = 'unclear';
  if (after.n < MIN_AFTER_ACTION) verdict = 'too_early';
  else if (before.k >= 2 && after.share <= before.share / 2) verdict = 'improved';
  else if (after.k >= 2 && after.share >= Math.max(15, before.share * 0.75)) verdict = 'still_raised';
  return { before, after, p: round2(p), significant: p < ALPHA, verdict, needed: MIN_AFTER_ACTION };
}

function alert(kind, severity, fields) {
  return { kind, severity, ...fields };
}

/**
 * Alerts for one course of one teacher.
 * ctx: { teacher: {_id, name}, courseName, courseCode, department, now }
 */
function courseAlerts(feedbacks, actions = [], ctx = {}) {
  const now = ctx.now ? new Date(ctx.now) : new Date();
  const terms = groupByTerm(feedbacks);
  if (terms.length === 0) return [];
  const cur = terms[terms.length - 1];
  const latest = Math.max(...cur.docs.map(f => new Date(f.createdAt).getTime()));
  if (now.getTime() - latest > STALE_MS) return [];
  const prev = terms.length > 1 ? terms[terms.length - 2] : null;
  const c = cur.stats;
  const base = {
    teacher: ctx.teacher || null, courseName: ctx.courseName, courseCode: ctx.courseCode || '',
    department: ctx.department || null, term: cur.label,
  };
  const id = (kind, extra = '') => `${kind}:${ctx.teacher?._id || ''}:${ctx.courseName}:${extra}`;
  const out = [];

  // 1. Overall rating compared with the previous term.
  if (prev && c.ratings.length >= MIN_RESPONSES && prev.stats.ratings.length >= MIN_RESPONSES) {
    const w = welchTest(prev.stats.ratings, c.ratings);
    const change = c.avgRating - prev.stats.avgRating;
    if (w && w.p < ALPHA && Math.abs(change) >= 0.4) {
      const fell = change < 0;
      out.push(alert(fell ? 'rating_drop' : 'rating_rise', fell ? (change <= -1 || w.p < 0.01 ? 'high' : 'medium') : 'positive', {
        ...base, id: id(fell ? 'rating_drop' : 'rating_rise'),
        title: fell ? 'Rating dropped' : 'Rating improved',
        detail: `Overall rating ${fell ? 'fell' : 'rose'} from ${prev.stats.avgRating.toFixed(2)} to ${c.avgRating.toFixed(2)} `
          + `(${prev.label}: ${prev.stats.responses} responses, ${cur.label}: ${c.responses}).`,
        evidence: { test: "Welch's t-test", p: round2(w.p), before: prev.stats.avgRating, after: c.avgRating, pText: fmtP(w.p) },
      }));
    }
  }

  // 2. Share of negative comments compared with the previous term.
  if (prev && c.sentimentN >= MIN_COMMENTED && prev.stats.sentimentN >= MIN_COMMENTED) {
    const a = prev.stats.sentiment.negative; const n0 = prev.stats.sentimentN;
    const b = c.sentiment.negative; const n1 = c.sentimentN;
    const change = b / n1 - a / n0;
    const p = fisherExact(a, n0, b, n1);
    if (p < ALPHA && Math.abs(change) >= 0.15) {
      const rose = change > 0;
      out.push(alert(rose ? 'negative_rise' : 'negative_fall', rose ? (change >= 0.3 ? 'high' : 'medium') : 'positive', {
        ...base, id: id(rose ? 'negative_rise' : 'negative_fall'),
        title: rose ? 'More negative comments' : 'Fewer negative comments',
        detail: `Negative comments ${rose ? 'rose' : 'fell'} from ${pct(a / n0)}% to ${pct(b / n1)}% `
          + `(${a} of ${n0} in ${prev.label}, ${b} of ${n1} in ${cur.label}).`,
        evidence: { test: "Fisher's exact test", p: round2(p), before: pct(a / n0), after: pct(b / n1), pText: fmtP(p) },
      }));
    }
  }

  // 3. Themes: new issues (compared with last term) and widespread ones (this term alone).
  const flaggedThemes = new Set();
  Object.entries(c.themeNeg).forEach(([theme, k1]) => {
    const n1 = c.commented;
    if (!n1) return;
    const share1 = k1 / n1;
    if (prev && prev.stats.commented >= MIN_COMMENTED && k1 >= 3) {
      const n0 = prev.stats.commented; const k0 = prev.stats.themeNeg[theme] || 0;
      const p = fisherExact(k0, n0, k1, n1);
      if (p < ALPHA && share1 - k0 / n0 >= 0.15) {
        flaggedThemes.add(theme);
        out.push(alert('emerging_issue', share1 >= 0.5 ? 'high' : 'medium', {
          ...base, id: id('emerging_issue', theme), theme,
          title: `New issue: ${themeLabel(theme)}`,
          detail: `${k1} of ${n1} students who commented (${pct(share1)}%) raised it this term, `
            + `against ${k0} of ${n0} (${pct(k0 / n0)}%) in ${prev.label}.`,
          evidence: { test: "Fisher's exact test", p: round2(p), before: pct(k0 / n0), after: pct(share1), pText: fmtP(p) },
        }));
      }
    }
    if (!flaggedThemes.has(theme) && k1 >= 4 && share1 >= 0.3) {
      flaggedThemes.add(theme);
      out.push(alert('widespread_issue', share1 >= 0.5 ? 'high' : 'medium', {
        ...base, id: id('widespread_issue', theme), theme,
        title: `Widespread issue: ${themeLabel(theme)}`,
        detail: `${k1} of ${n1} students who commented (${pct(share1)}%) raised it in ${cur.label}.`,
        evidence: { before: null, after: pct(share1) },
      }));
    }
  });

  // 4. Low rating this term (below the "neutral" midpoint of the 1-5 scale).
  if (c.ratings.length >= MIN_RESPONSES && c.avgRating > 0 && c.avgRating < 3 && !out.some(a => a.kind === 'rating_drop')) {
    out.push(alert('low_rating', c.avgRating < 2.5 ? 'high' : 'medium', {
      ...base, id: id('low_rating'),
      title: 'Low rating',
      detail: `Overall rating is ${c.avgRating.toFixed(2)} out of 5 from ${c.responses} responses in ${cur.label}.`,
      evidence: { after: c.avgRating },
    }));
  }

  // 5. "You said, we did": check the changes marked as done.
  actions.forEach(action => {
    const e = actionEffect(action, feedbacks);
    if (!e) return;
    const label = themeLabel(action.theme);
    const since = fmtDate(action.doneAt);
    const what = action.action.length > 80 ? `${action.action.slice(0, 77).trimEnd()}…` : action.action;
    if (e.verdict === 'still_raised') {
      out.push(alert('still_raised', 'medium', {
        ...base, id: id('still_raised', String(action._id)), theme: action.theme,
        title: `Still raised: ${label}`,
        detail: `Marked as done on ${since} ("${what}"), but ${e.after.k} of ${e.after.n} `
          + `students who commented since (${e.after.share}%) still raise it.`,
        evidence: { before: e.before.share, after: e.after.share },
      }));
    } else if (e.verdict === 'improved') {
      out.push(alert('issue_improved', 'positive', {
        ...base, id: id('issue_improved', String(action._id)), theme: action.theme,
        title: e.significant ? `Change worked: ${label}` : `Fewer complaints since the change: ${label}`,
        detail: `Complaints fell from ${e.before.share}% to ${e.after.share}% of commenting students `
          + `after the change on ${since}.`
          + (e.significant ? '' : ' The number of responses is still small, so this may partly be chance.'),
        evidence: { test: "Fisher's exact test", p: e.p, before: e.before.share, after: e.after.share, pText: fmtP(e.p) },
      }));
    }
  });

  // "Still raised" already says the issue is widespread; do not report it twice.
  const stillRaised = new Set(out.filter(a => a.kind === 'still_raised').map(a => a.theme));
  return out.filter(a => !(a.kind === 'widespread_issue' && stillRaised.has(a.theme)));
}

/**
 * Low participation shortly before the deadline.
 * rows: [{ assignment, eligible, submitted }] for open assignments.
 */
function participationAlerts(rows, now = new Date()) {
  const out = [];
  rows.forEach(({ assignment: a, eligible, submitted }) => {
    if (!a?.feedbackDeadline || eligible < MIN_RESPONSES) return;
    const msLeft = new Date(a.feedbackDeadline).getTime() - new Date(now).getTime();
    const daysLeft = msLeft / (24 * 3600 * 1000);
    if (msLeft <= 0 || daysLeft > 3) return;
    const rate = submitted / eligible;
    if (rate >= 0.5) return;
    const when = daysLeft < 1 ? 'less than a day' : `${Math.ceil(daysLeft)} day${Math.ceil(daysLeft) === 1 ? '' : 's'}`;
    out.push(alert('low_participation', rate < 0.25 ? 'high' : 'medium', {
      id: `low_participation:${a._id}`,
      teacher: a.teacher ? { _id: a.teacher._id || a.teacher, name: a.teacher.name } : null,
      courseName: a.courseName, courseCode: a.courseCode || '',
      department: a.department || null, term: termOf(now).label,
      title: 'Low response rate',
      detail: `${submitted} of ${eligible} students (${pct(rate)}%) have given feedback for series ${a.series}; `
        + `the deadline is in ${when}.`,
      evidence: { after: pct(rate) },
    }));
  });
  return out;
}

function sortAlerts(alerts) {
  return alerts.sort((a, b) => (SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity])
    || String(a.courseName).localeCompare(String(b.courseName)));
}

function countAlerts(alerts) {
  const counts = { high: 0, medium: 0, positive: 0 };
  alerts.forEach(a => { counts[a.severity] = (counts[a.severity] || 0) + 1; });
  return counts;
}

/** Group feedback by teacher and course: [{ teacher, courseName, feedbacks }]. */
function groupByCourse(feedbacks) {
  const map = new Map();
  feedbacks.forEach(f => {
    const key = `${f.teacher?._id || f.teacher}|${f.courseName}`;
    if (!map.has(key)) map.set(key, { teacher: String(f.teacher?._id || f.teacher), courseName: f.courseName, feedbacks: [] });
    map.get(key).feedbacks.push(f);
  });
  return [...map.values()];
}

module.exports = {
  termOf,
  termSeries,
  courseAlerts,
  participationAlerts,
  actionEffect,
  sortAlerts,
  countAlerts,
  groupByCourse,
  MIN_RESPONSES,
  MIN_COMMENTED,
};
