/**
 * Feedback Intelligence: checks that need no database and no running NLP service.
 * Run: node test_feature_8_nlp.js
 */
const assert = require('assert');
const http = require('http');
const { redactPII } = require('./utils/privacy');
const { assessQuality } = require('./utils/responseQuality');

let passed = 0;
async function test(name, fn) {
  await fn();
  passed++;
  console.log(`PASS  ${name}`);
}

(async () => {
  await test('privacy: e-mail, phone, roll number and name are removed', () => {
    const r = redactPII('Roll 2204040, mail me at abc.d@gmail.com or +8801712345678. My name is Rahim Uddin and sir is good');
    assert.ok(!/2204040|gmail|01712345678|Rahim/.test(r.text), r.text);
    assert.strictEqual(r.count, 4);
    assert.ok(r.text.includes('sir is good'));
  });

  await test('privacy: ordinary numbers and text are left alone', () => {
    const r = redactPII('We had 3 class tests in 2026 and 2.5 hours of lab');
    assert.strictEqual(r.count, 0);
  });

  await test('quality: identical ratings for every question are flagged', () => {
    const five = [{ score: 5 }, { score: 5 }, { score: 5 }];
    const q = assessQuality({ courseContentOrg: { responses: five }, coFeedback: [{ responses: five }] });
    assert.strictEqual(q.straightLined, true);
    const mixed = assessQuality({ courseContentOrg: { responses: five }, coFeedback: [{ responses: [{ score: 4 }, ...five] }] });
    assert.strictEqual(mixed.straightLined, false);
  });

  // Loading the service also loads the Mongoose models (no connection is opened).
  delete process.env.NLP_SERVICE_URL;
  const fi = require('./services/feedbackIntelligence');

  await test('comments are collected with their field paths', () => {
    const c = fi.collectComments({
      courseContentOrg: { comment: 'Good content' },
      coFeedback: [{ comment: '' }, { comment: 'CO2 was hard' }],
      courseTeacherEval: { comment: 'no comments' },
      customSections: [{ comment: 'Extra' }],
    });
    assert.deepStrictEqual(c.map(x => x.field), ['courseContentOrg.comment', 'coFeedback.1.comment', 'customSections.0.comment']);
  });

  await test('insights without the NLP service use the stored results', async () => {
    const feedbacks = [
      { _id: '1', sentiment: 'negative', quality: { straightLined: true, piiRedacted: 1 },
        courseTeacherEval: { comment: 'too fast' },
        nlp: { status: 'done', flagged: false, comments: [{ field: 'courseTeacherEval.comment', sentiment: 'negative', score: -0.4,
          language: 'en', themes: [{ theme: 'pace', label: 'Pace of teaching', sentiment: 'negative' }] }] } },
      { _id: '2', sentiment: null, courseTeacherEval: { comment: 'valo' }, nlp: { status: 'pending' } },
    ];
    const r = await fi.buildInsights(feedbacks, 'test');
    assert.strictEqual(r.configured, false);
    assert.strictEqual(r.source, 'stored');
    assert.strictEqual(r.sentiment.negative, 1);
    assert.strictEqual(r.topIssues[0].theme, 'pace');
    assert.strictEqual(r.quality.straightLined, 1);
    assert.strictEqual(r.quality.analysis.pending, 1);
  });

  await test('NLP client gives up after its timeout instead of hanging', async () => {
    const server = http.createServer(() => { /* never answers */ });
    await new Promise(r => server.listen(0, '127.0.0.1', r));
    process.env.NLP_SERVICE_URL = `http://127.0.0.1:${server.address().port}`;
    const nlp = require('./services/nlpClient');
    const t0 = Date.now();
    await assert.rejects(nlp.insights(['x'], 3, 300), /timed out/);
    assert.ok(Date.now() - t0 < 2000);
    server.closeAllConnections();
    server.close();
    delete process.env.NLP_SERVICE_URL;
  });

  console.log(`\n${passed} checks passed`);
  process.exit(0);
})().catch(err => {
  console.error('FAIL ', err.message);
  process.exit(1);
});
