/**
 * Demo feedback generator: checks that need no database.
 * Run: node test_feature_10_demo_data.js
 */
const assert = require('assert');
const mongoose = require('mongoose');

delete process.env.NLP_SERVICE_URL;
const TEXT = require('./seed/demoContent');
const STORY = require('./seed/demoStories');
const demo = require('./services/demoData');
const trends = require('./services/trends');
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
const everyFeedback = [...set.feedbacks, ...set.pastFeedbacks];
const byCourse = (fs, c) => fs.filter(f => f.courseName === c.courseName);

test('comment library has no repeated comments', () => {
  const all = [];
  const walk = (v) => (Array.isArray(v) ? all.push(...v) : Object.values(v).forEach(walk));
  walk(TEXT.teacher); walk(TEXT.content); walk(TEXT.facilities); walk(STORY.issues); walk(STORY.past);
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
  const all = everyFeedback.flatMap(comments);
  assert.strictEqual(new Set(all.map(t => t.toLowerCase())).size, all.length);
  const scores = (f) => [f.courseContentOrg, f.academicFacilities, f.courseTeacherEval, ...f.coFeedback]
    .map(sec => sec.responses.map(r => r.score));
  const whole = everyFeedback.map(f => JSON.stringify([comments(f), scores(f)]));
  assert.strictEqual(new Set(whole).size, everyFeedback.length, 'every feedback is different');
});

test('the full form is answered with whole ratings 1-5', () => {
  everyFeedback.forEach(f => {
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
  [...Object.values(TEXT.teacher), STORY.past.teacher, STORY.issues.pace, STORY.issues.assessment]
    .forEach(g => ['positive', 'mixed', 'negative'].forEach(b => (g[b] || []).forEach(t => tone.set(t, b))));
  everyFeedback.forEach(f => {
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
  const labIssues = [...STORY.issues.lab.negative, ...STORY.issues.lab.mixed];
  const complaints = lab.filter(f => labIssues.includes(f.academicFacilities.comment)).length;
  assert.ok(complaints >= 18, `${complaints} lab complaints`);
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

test('previous term: fewer responses from an earlier batch, not in this term\'s reports', () => {
  COURSES.forEach(c => {
    const past = byCourse(set.pastFeedbacks, c);
    assert.ok(past.length >= 40 && past.length <= 48, `${past.length} responses`);
    assert.strictEqual(new Set(past.map(f => String(f.assignment))).size, 1);
    assert.notStrictEqual(String(past[0].assignment), String(c._id));
    past.forEach(f => {
      assert.strictEqual(trends.termOf(f.createdAt).key, '2026-1', f.createdAt.toISOString());
      assert.ok(f.isDemo && String(f.teacher) === String(c.teacher));
    });
    const share = past.filter(f => comments(f).length > 0).length / past.length;
    assert.ok(share > 0.5 && share < 0.85, `comment share ${share}`);
  });
});

test('early in a term, both offerings still fall in one term each, one after the other', () => {
  [new Date('2027-01-03T10:00:00Z'), new Date('2026-07-02T06:00:00Z'), new Date('2026-06-29T12:00:00Z')].forEach(now => {
    const courses = [assignment('ETE 3101', 'Digital Communication', { createdAt: new Date(now - 60 * 86400000), feedbackDeadline: null })];
    const out = demo.buildDemoSet({ assignments: courses, config: CONFIG, now, seed: 5 });
    const termsNow = new Set(out.feedbacks.map(f => trends.termOf(f.createdAt).key));
    const termsPast = new Set(out.pastFeedbacks.map(f => trends.termOf(f.createdAt).key));
    assert.deepStrictEqual([...termsNow], [trends.termOf(now).key], now.toISOString());
    assert.strictEqual(termsPast.size, 1);
    const [y, h] = trends.termOf(now).key.split('-').map(Number);
    assert.strictEqual([...termsPast][0], h === 1 ? `${y - 1}-2` : `${y}-1`, now.toISOString());
    assert.ok(out.feedbacks.every(f => f.createdAt <= now));
  });
});

test('teacher updates for "You said, we did"', () => {
  const statuses = set.actions.map(a => a.status);
  assert.deepStrictEqual([...new Set(statuses)].sort(), ['done', 'in_progress', 'planned']);
  set.actions.forEach(a => {
    const c = COURSES.find(x => x.courseName === a.courseName);
    assert.ok(a.isDemo && c && String(a.teacher) === String(c.teacher) && a.courseCode === c.courseCode);
    assert.ok(a.issue.length <= 200 && a.action.length <= 600);
    assert.ok(a.createdAt <= a.updatedAt && a.updatedAt <= NOW);
    if (a.status === 'done') {
      // Finished between last term's feedback and this term's, so this term shows whether it worked.
      const course = byCourse(set.feedbacks, c);
      const last = byCourse(set.pastFeedbacks, c);
      assert.ok(a.doneAt > new Date(Math.max(...last.map(f => f.createdAt))));
      assert.ok(a.doneAt < new Date(Math.min(...course.map(f => f.createdAt))));
    } else {
      assert.strictEqual(a.doneAt, null);
    }
  });
  const lab = set.actions.find(a => a.courseName === 'Microwave Engineering Sessional');
  assert.strictEqual(lab.theme, 'lab');
  // The admin dashboard shows the 4 most recently updated first: one of them is a finished change.
  const recent = [...set.actions].sort((x, y) => y.updatedAt - x.updatedAt).slice(0, 4);
  assert.ok(recent.some(a => a.status === 'done'), recent.map(a => a.status).join());
});

test('ratings alone already show a drop and a rise against the previous term', () => {
  const alerts = (profile) => {
    const c = COURSES[set.courses.findIndex(x => x.profile === profile)];
    return trends.courseAlerts(byCourse(everyFeedback, c), [], { courseName: c.courseName, now: NOW }).map(a => a.kind);
  };
  assert.ok(alerts('fast').includes('rating_drop'));
  assert.ok(alerts('clear').includes('rating_rise'));
  assert.ok(!alerts('dry').some(k => k.startsWith('rating')));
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
