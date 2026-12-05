/**
 * Demo feedback generator: checks that need no database.
 * Run: node test_feature_10_demo_data.js
 */
const assert = require('assert');
const mongoose = require('mongoose');

delete process.env.NLP_SERVICE_URL;
const TEXT = require('./seed/demoContent');
const demo = require('./services/demoData');
const FeedbackConfig = require('./models/FeedbackConfig');
const { feedbackAverage } = require('./utils/feedbackScores');

let passed = 0;
function test(name, fn) {
  fn();
  passed++;
  console.log(`PASS  ${name}`);
}

const NOW = new Date('2026-12-06T12:00:00Z');
const ETE = { _id: new mongoose.Types.ObjectId(), code: 'ETE', name: 'Electronics & Telecommunication Engineering' };
const COS = [1, 2, 3].map(n => ({ coNumber: n, title: `Course outcome ${n}`, description: '' }));

function assignment(courseCode, courseName, extra = {}) {
  return {
    _id: new mongoose.Types.ObjectId(),
    courseCode,
    courseName,
    department: ETE,
    series: '22',
    teacher: new mongoose.Types.ObjectId(),
    courseOutcomes: COS,
    createdAt: new Date('2026-11-01T08:00:00Z'),
    feedbackDeadline: new Date('2026-12-10T18:00:00Z'),
    ...extra,
  };
}

const COURSES = [
  assignment('ETE 3101', 'Digital Communication'),
  assignment('ETE 3103', 'Microwave Engineering'),
  assignment('ETE 3105', 'Digital Signal Processing'),
  assignment('ETE 3107', 'Computer Networks'),
  assignment('ETE 3104', 'Microwave Engineering Sessional'),
];
const CONFIG = FeedbackConfig.getDefaultPayload();
const comments = (f) => [f.courseTeacherEval.comment, f.courseContentOrg.comment, f.academicFacilities.comment]
  .filter(Boolean);

const set = demo.buildDemoSet({ assignments: COURSES, config: CONFIG, now: NOW, seed: 42 });

test('comment library has no repeated comments', () => {
  const all = [];
  const walk = (v) => (Array.isArray(v) ? all.push(...v) : Object.values(v).forEach(walk));
  walk(TEXT.teacher); walk(TEXT.content); walk(TEXT.facilities);
  const norm = all.map(t => t.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim());
  const dupes = norm.filter((t, i) => norm.indexOf(t) !== i);
  assert.deepStrictEqual(dupes, []);
  assert.ok(all.length >= 380, `only ${all.length} comments`);
  assert.ok(!all.some(t => /\b(sir|madam|ma'am)\b/i.test(t)), 'comments must fit any teacher');
});

test('60 students give feedback to each of the 5 courses', () => {
  assert.strictEqual(set.students.length, 60);
  assert.strictEqual(set.feedbacks.length, 300);
  assert.strictEqual(set.logs.length, 300);
  COURSES.forEach(c => assert.strictEqual(set.feedbacks.filter(f => f.assignment === c._id).length, 60));
  const pairs = new Set(set.logs.map(l => `${l.student}:${l.assignment}`));
  assert.strictEqual(pairs.size, 300, 'one feedback per student per course');
});

test('every feedback has a comment and no comment is repeated', () => {
  assert.ok(set.feedbacks.every(f => comments(f).length > 0));
  const all = set.feedbacks.flatMap(comments);
  assert.strictEqual(new Set(all.map(t => t.toLowerCase())).size, all.length);
  const whole = set.feedbacks.map(f => JSON.stringify([comments(f), f.coFeedback.map(c => c.responses.map(r => r.score))]));
  assert.strictEqual(new Set(whole).size, 300);
});

test('the full form is answered with whole ratings 1-5', () => {
  set.feedbacks.forEach(f => {
    assert.strictEqual(f.courseContentOrg.responses.length, 1);
    assert.strictEqual(f.academicFacilities.responses.length, 1);
    assert.strictEqual(f.courseTeacherEval.responses.length, 1);
    assert.strictEqual(f.coFeedback.length, 3);
    f.coFeedback.forEach(co => {
      assert.strictEqual(co.responses.length, 3);
      assert.match(co.responses[0].questionText, /CO\d/);
    });
    const scores = [f.courseContentOrg, f.academicFacilities, f.courseTeacherEval, ...f.coFeedback]
      .flatMap(s => s.responses.map(r => r.score));
    assert.ok(scores.every(s => Number.isInteger(s) && s >= 1 && s <= 5));
    assert.strictEqual(f.courseTeacherEval.rating, f.courseTeacherEval.responses[0].score);
    assert.strictEqual(f.isDemo, true);
    assert.strictEqual(f.nlp.status, 'pending');
  });
});

test('comments match the ratings', () => {
  const tone = new Map();
  Object.values(TEXT.teacher).forEach(g => ['positive', 'mixed', 'negative'].forEach(b => g[b].forEach(t => tone.set(t, b))));
  set.feedbacks.forEach(f => {
    const t = f.courseTeacherEval.comment;
    if (!t) return;
    const score = f.courseTeacherEval.rating;
    if (score >= 5) assert.notStrictEqual(tone.get(t), 'negative', `${score}: ${t}`);
    if (score <= 2) assert.notStrictEqual(tone.get(t), 'positive', `${score}: ${t}`);
  });
  const quality = set.feedbacks.filter(f => f.quality.straightLined).length;
  assert.ok(quality < 30, `${quality} straight-lined responses`);
});

test('courses differ: one strong course, one weaker, a lab with facility complaints', () => {
  const avg = (c) => {
    const fs = set.feedbacks.filter(f => f.assignment === c._id);
    return fs.reduce((s, f) => s + feedbackAverage(f), 0) / fs.length;
  };
  const byProfile = Object.fromEntries(set.courses.map(c => [c.profile, c]));
  assert.strictEqual(byProfile.facilities.courseName, 'Microwave Engineering Sessional');
  assert.ok(byProfile.clear.avgTeacherRating > byProfile.dry.avgTeacherRating + 0.6);
  assert.ok(avg(COURSES[0]) > avg(COURSES[3]));
  const lab = set.feedbacks.filter(f => f.assignment === COURSES[4]._id && f.academicFacilities.comment);
  assert.ok(lab.length >= 15);
  assert.ok(lab.some(f => TEXT.facilities.lab.negative.includes(f.academicFacilities.comment)));
});

test('demo rolls never clash with real ones and names are unique', () => {
  const rolls = set.students.map(s => s.roll);
  assert.strictEqual(new Set(rolls).size, 60);
  assert.ok(rolls.every(r => /^2204\d{3}$/.test(r) && Number(r.slice(4)) >= demo.FIRST_SERIAL), rolls[0]);
  assert.strictEqual(new Set(set.students.map(s => s.name)).size, 60);
  assert.ok(set.students.every(s => s.isDemo && s.series === '22'));
  const taken = new Set(['2204181', '2204182']);
  const again = demo.buildDemoSet({ assignments: COURSES.slice(0, 1), config: CONFIG, now: NOW, seed: 1, takenRolls: taken });
  assert.ok(!again.students.some(s => taken.has(s.roll)));
});

test('submission times fall inside the feedback window', () => {
  set.feedbacks.forEach(f => {
    assert.ok(f.createdAt <= NOW, f.createdAt.toISOString());
    assert.ok(f.createdAt >= new Date('2026-11-27T00:00:00Z'), f.createdAt.toISOString());
  });
  const closed = assignment('ETE 3109', 'Antenna Engineering', { feedbackDeadline: new Date('2026-11-25T18:00:00Z') });
  const past = demo.buildDemoSet({ assignments: [closed], config: CONFIG, now: NOW, seed: 7 });
  assert.ok(past.feedbacks.every(f => f.createdAt < closed.feedbackDeadline));
});

test('sessional courses and comment tone', () => {
  assert.strictEqual(demo.isLabCourse({ courseCode: 'ETE 3104', courseName: 'Microwave Engineering Sessional' }), true);
  assert.strictEqual(demo.isLabCourse({ courseCode: 'CSE 2202', courseName: 'Data Structures' }), true);
  assert.strictEqual(demo.isLabCourse({ courseCode: 'ETE 3101', courseName: 'Digital Communication' }), false);
  assert.strictEqual(demo.bucketFor(5, () => 0.9), 'positive');
  assert.strictEqual(demo.bucketFor(3, () => 0.1), 'mixed');
  assert.strictEqual(demo.bucketFor(1, () => 0.9), 'negative');
});

test('custom questions and "all series" courses', () => {
  const config = { ...CONFIG, customSections: [{ id: 'extra', title: 'Online classes', scaleType: 'likert', questions: [{ id: 'x1', text: 'Online materials were useful' }] }] };
  const all = assignment('ETE 3111', 'Engineering Economics', { series: 'all' });
  const out = demo.buildDemoSet({ assignments: [all], config, now: NOW, seed: 3, seriesByDepartment: { [String(ETE._id)]: '23' } });
  assert.ok(out.students.every(s => s.roll.startsWith('2304')));
  assert.ok(out.feedbacks.every(f => f.customSections[0].responses.length === 1));
});

console.log(`\n${passed} checks passed`);
process.exit(0);
