/**
 * Early-warning trends and "You said, we did": checks that need no database.
 * Run: node test_feature_9_trends.js
 */
const assert = require('assert');

delete process.env.NLP_SERVICE_URL;
const { welchTest, fisherExact, tTwoSidedP } = require('./utils/stats');
const trends = require('./services/trends');

let passed = 0;
function test(name, fn) {
  fn();
  passed++;
  console.log(`PASS  ${name}`);
}

const NOW = new Date('2026-11-20T10:00:00Z');
const LAST_TERM = '2026-04-10T10:00:00Z';
const THIS_TERM = '2026-11-10T10:00:00Z';

/** A feedback with one rating and one analysed comment. */
function fb(at, score, { sentiment = 'neutral', neg = [], comment = true } = {}) {
  return {
    teacher: 't1',
    courseName: 'Digital Communication',
    createdAt: new Date(at),
    courseTeacherEval: { responses: [{ score }] },
    sentiment: comment ? sentiment : null,
    nlp: comment
      ? { status: 'done', comments: [{ field: 'courseTeacherEval.comment', sentiment,
        themes: neg.map(theme => ({ theme, sentiment: 'negative' })) }] }
      : { status: 'no_text' },
  };
}
const many = (n, make) => Array.from({ length: n }, (_, i) => make(i));
const kinds = (alerts) => alerts.map(a => a.kind).sort();
const ctx = { teacher: { _id: 't1', name: 'Demo' }, courseName: 'Digital Communication', now: NOW };

test('statistics: t and Fisher p-values match textbook values', () => {
  assert.strictEqual(tTwoSidedP(2.228, 10).toFixed(3), '0.050');
  assert.strictEqual(fisherExact(3, 4, 1, 4).toFixed(4), '0.4857');
  assert.strictEqual(fisherExact(1, 10, 11, 14).toFixed(5), '0.00276');
  assert.ok(welchTest([4, 5, 4, 5, 4, 4, 5], [3, 3, 4, 2, 3, 3]).p < 0.01);
  assert.strictEqual(welchTest([4], [3, 3]), null);
});

test('terms are half-years', () => {
  assert.strictEqual(trends.termOf('2026-03-01').label, 'Jan–Jun 2026');
  assert.strictEqual(trends.termOf('2026-09-01').label, 'Jul–Dec 2026');
  assert.ok(trends.termOf('2025-12-31').key < trends.termOf('2026-01-02').key);
});

test('a real drop in ratings raises an alert', () => {
  const data = [
    ...many(12, i => fb(LAST_TERM, [4, 5, 4, 5][i % 4])),
    ...many(12, i => fb(THIS_TERM, [3, 3, 4, 2][i % 4])),
  ];
  const alerts = trends.courseAlerts(data, [], ctx);
  const drop = alerts.find(a => a.kind === 'rating_drop');
  assert.ok(drop, kinds(alerts).join());
  assert.ok(drop.evidence.p < 0.05);
  assert.strictEqual(drop.term, 'Jul–Dec 2026');
});

test('small samples and noise raise no rating alert', () => {
  const tiny = [...many(3, () => fb(LAST_TERM, 5)), ...many(3, () => fb(THIS_TERM, 2))];
  assert.ok(!kinds(trends.courseAlerts(tiny, [], ctx)).includes('rating_drop'));
  const noise = [...many(15, i => fb(LAST_TERM, [4, 5, 3][i % 3])), ...many(15, i => fb(THIS_TERM, [4, 3, 5, 4][i % 4]))];
  assert.deepStrictEqual(trends.courseAlerts(noise, [], ctx), []);
});

test('a theme that becomes common is reported as a new issue', () => {
  const data = [
    ...many(12, () => fb(LAST_TERM, 4, { sentiment: 'positive' })),
    ...many(12, i => fb(THIS_TERM, 4, i < 7 ? { sentiment: 'negative', neg: ['lab'] } : { sentiment: 'positive' })),
  ];
  const alerts = trends.courseAlerts(data, [], ctx);
  const issue = alerts.find(a => a.kind === 'emerging_issue');
  assert.ok(issue, kinds(alerts).join());
  assert.strictEqual(issue.theme, 'lab');
  assert.ok(alerts.some(a => a.kind === 'negative_rise'));
});

test('without history, a widespread issue and a low rating are still reported', () => {
  const data = many(10, i => fb(THIS_TERM, 2, i < 5 ? { sentiment: 'negative', neg: ['facilities'] } : {}));
  const alerts = trends.courseAlerts(data, [], ctx);
  assert.deepStrictEqual(kinds(alerts), ['low_rating', 'widespread_issue']);
  assert.strictEqual(alerts.find(a => a.kind === 'widespread_issue').severity, 'high');
});

test('feedback older than a year raises nothing', () => {
  const old = many(10, () => fb('2024-03-01', 1, { sentiment: 'negative', neg: ['lab'] }));
  assert.deepStrictEqual(trends.courseAlerts(old, [], ctx), []);
});

test('a change marked as done is checked against later feedback', () => {
  const action = { _id: 'a1', theme: 'lab', status: 'done', doneAt: new Date('2026-08-01'), action: 'New oscilloscopes' };
  const before = many(10, i => fb(LAST_TERM, 3, i < 6 ? { sentiment: 'negative', neg: ['lab'] } : {}));
  const fixed = [...before, ...many(10, i => fb(THIS_TERM, 4, i < 1 ? { sentiment: 'negative', neg: ['lab'] } : {}))];
  const stuck = [...before, ...many(10, i => fb(THIS_TERM, 3, i < 5 ? { sentiment: 'negative', neg: ['lab'] } : {}))];
  assert.strictEqual(trends.actionEffect(action, fixed).verdict, 'improved');
  assert.strictEqual(trends.actionEffect(action, stuck).verdict, 'still_raised');
  assert.ok(trends.courseAlerts(fixed, [action], ctx).some(a => a.kind === 'issue_improved'));
  assert.ok(trends.courseAlerts(stuck, [action], ctx).some(a => a.kind === 'still_raised'));
  const early = [...before, ...many(2, () => fb(THIS_TERM, 4))];
  assert.strictEqual(trends.actionEffect(action, early).verdict, 'too_early');
  assert.strictEqual(trends.actionEffect({ ...action, status: 'planned' }, fixed), null);
});

test('low participation is reported only close to the deadline', () => {
  const at = (days) => new Date(NOW.getTime() + days * 24 * 3600 * 1000);
  const a = (days) => ({ _id: 'x', courseName: 'C', series: '22', teacher: { _id: 't1', name: 'T' }, feedbackDeadline: at(days) });
  const one = (days, submitted, eligible = 40) => trends.participationAlerts([{ assignment: a(days), eligible, submitted }], NOW);
  assert.strictEqual(one(2, 3)[0].severity, 'high');
  assert.strictEqual(one(2, 15)[0].severity, 'medium');
  assert.strictEqual(one(10, 3).length, 0);
  assert.strictEqual(one(2, 30).length, 0);
  assert.strictEqual(one(-1, 3).length, 0);
  assert.strictEqual(one(2, 1, 3).length, 0);
});

test('term series for charts', () => {
  const data = [...many(6, () => fb(LAST_TERM, 4, { sentiment: 'positive' })),
    ...many(4, i => fb(THIS_TERM, 3, { sentiment: i < 2 ? 'negative' : 'neutral', neg: i < 2 ? ['pace'] : [] }))];
  const series = trends.termSeries(data);
  assert.deepStrictEqual(series.map(t => t.label), ['Jan–Jun 2026', 'Jul–Dec 2026']);
  assert.strictEqual(series[1].negativeShare, 50);
  assert.strictEqual(series[1].topIssues[0].theme, 'pace');
  assert.strictEqual(series[0].avgRating, 4);
});

console.log(`\n${passed} checks passed`);
process.exit(0);
