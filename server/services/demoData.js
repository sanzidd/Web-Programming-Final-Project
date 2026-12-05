/**
 * Demo feedback: realistic feedback from demo students, for showing the system to others.
 *
 *  - buildDemoSet(): pure generator (no database), used by the functions below and by the tests.
 *  - demoStatus() / addDemoData() / removeDemoData(): read, create and delete the demo set.
 *
 * Demo students, feedback and submission logs carry `isDemo: true`, so they can be removed
 * without touching real data. Demo students get rolls with serial 181 and above (beyond any
 * department's intake, so they never take a real student's roll) and a random password that
 * nobody knows, so nobody can log in as one.
 */
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const mongoose = require('mongoose');
const Student = require('../models/Student');
const Feedback = require('../models/Feedback');
const FeedbackLog = require('../models/FeedbackLog');
const CourseAssignment = require('../models/CourseAssignment');
const Teacher = require('../models/Teacher');
const FeedbackConfig = require('../models/FeedbackConfig');
const NlpInsight = require('../models/NlpInsight');
const { aggregateScores } = require('../utils/feedbackScores');
const { assessQuality } = require('../utils/responseQuality');
const { DEPT_CODE_BY_ROLL_DIGITS, twoDigitSeries } = require('../utils/rollUtils');
const { resolveCOQuestionText } = require('./reportSectionBuilder');
const TEXT = require('../seed/demoContent');

const STUDENTS_PER_COURSE = 60;
const MAX_COURSES = 5;
const FIRST_SERIAL = 181;
const DAY = 24 * 60 * 60 * 1000;

/**
 * Course profiles: mean rating per part of the form and which teacher comments to use.
 * Different profiles make the courses differ the way real courses do (one excellent course,
 * one taught too fast, one with exam concerns, ...).
 */
const PROFILES = {
  clear: { teacher: 4.5, content: 4.3, co: 4.3, assess: 4.1, facilities: 3.7, comments: 'clear' },
  fast: { teacher: 3.6, content: 3.9, co: 3.7, assess: 3.5, facilities: 3.6, comments: 'fast' },
  exams: { teacher: 3.9, content: 3.6, co: 3.6, assess: 3.0, facilities: 3.5, comments: 'exams' },
  dry: { teacher: 3.3, content: 3.5, co: 3.4, assess: 3.6, facilities: 3.3, comments: 'dry' },
  facilities: { teacher: 4.1, content: 4.0, co: 3.9, assess: 3.8, facilities: 2.5, comments: null },
};
const PROFILE_ORDER = ['clear', 'fast', 'exams', 'dry', 'facilities'];

// Per course: 40 teacher comments, the other 20 feedbacks get a content or facilities comment,
// plus a few students who write in more than one box.
const TEACHER_COMMENTS = 40;
const EXTRA_CONTENT = 3;
const EXTRA_FACILITIES = 3;
const EXTRA_FACILITIES_FOCUS = 9;

// ── small helpers ──
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle(list, rng) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function normal(rng) {
  const u = Math.max(rng(), 1e-9);
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rng());
}

const clampScore = (v) => Math.min(5, Math.max(1, Math.round(v)));
const normText = (t) => String(t).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const idOf = (v) => String(v?._id || v || '');

/** Sessional (lab) course: RUET sessional course codes end in an even digit. */
function isLabCourse(a) {
  if (/\b(lab|laboratory|sessional)\b/i.test(`${a?.courseName || ''} ${a?.courseCode || ''}`)) return true;
  const digits = String(a?.courseCode || '').match(/\d+/g);
  if (!digits) return false;
  const last = digits[digits.length - 1];
  return Number(last[last.length - 1]) % 2 === 0;
}

/** Comment tone that fits a rating: 5 positive, 4 mostly positive, 3 mixed, 1-2 negative. */
function bucketFor(score, rng) {
  if (score >= 5) return 'positive';
  if (score === 4) return rng() < 0.75 ? 'positive' : 'mixed';
  if (score === 3) return 'mixed';
  if (score === 2) return rng() < 0.75 ? 'negative' : 'mixed';
  return 'negative';
}

const NEXT_BUCKETS = {
  positive: ['positive', 'mixed'],
  mixed: ['mixed', 'positive', 'negative'],
  negative: ['negative', 'mixed'],
};

/** Hands out comments so that no comment is used twice in one demo set. */
class CommentBank {
  constructor(rng) {
    this.rng = rng;
    this.lists = new Map();
    this.used = new Set();
  }

  take(list) {
    if (!Array.isArray(list) || list.length === 0) return null;
    let queue = this.lists.get(list);
    if (!queue) {
      queue = shuffle(list, this.rng);
      this.lists.set(list, queue);
    }
    while (queue.length > 0) {
      const text = queue.pop();
      const key = normText(text);
      if (!this.used.has(key)) {
        this.used.add(key);
        return text;
      }
    }
    return null;
  }

  /** First unused comment from `groups` (objects with positive/mixed/negative lists), best tone first. */
  pick(groups, bucket) {
    for (const b of NEXT_BUCKETS[bucket]) {
      for (const g of groups) {
        const text = g && this.take(g[b]);
        if (text) return text;
      }
    }
    return null;
  }
}

/** Unique, realistic Bangladeshi names. */
function nameMaker(rng) {
  const used = new Set();
  const femaleOnly = new Set(['Sultana', 'Akter', 'Jahan']);
  const maleOnly = new Set(['Mia']);
  const hinduFirst = new Set(TEXT.names.hinduFirst);
  return () => {
    for (let tries = 0; tries < 500; tries++) {
      const female = rng() < 0.38;
      const firstList = female ? TEXT.names.female : TEXT.names.male;
      const first = firstList[Math.floor(rng() * firstList.length)];
      const surnames = (hinduFirst.has(first) ? TEXT.names.surnames.hindu : TEXT.names.surnames.muslim)
        .filter(s => (female ? !maleOnly.has(s) : !femaleOnly.has(s)) && s !== first);
      const last = surnames[Math.floor(rng() * surnames.length)];
      const prefix = !female && !hinduFirst.has(first) && rng() < 0.45 ? 'Md. ' : '';
      const name = `${prefix}${first} ${last}`;
      if (!used.has(name)) {
        used.add(name);
        return name;
      }
    }
    throw new Error('Ran out of demo student names');
  };
}

/** Questions of a configured section (blank ones are skipped, as in the real form). */
const questionsOf = (section) => (section?.questions || []).filter(q => q && String(q.text || '').trim());

function sectionResponses(questions, scoreFor, formatText) {
  return questions.map((q, idx) => ({
    questionId: q.id || `q_${idx + 1}`,
    questionText: formatText ? formatText(q.text, idx) : String(q.text).trim(),
    score: scoreFor(idx),
  }));
}

/** Two-digit series of an assignment ("22", "2022", "Series 22" -> "22"); '' for "all". */
function assignmentSeries(a) {
  const token = (String(a?.series || '').match(/\d{2,4}/) || [])[0];
  return token ? twoDigitSeries(token) : '';
}

const ROLL_DIGITS_BY_CODE = Object.fromEntries(Object.entries(DEPT_CODE_BY_ROLL_DIGITS).map(([d, c]) => [c, d]));

/**
 * Builds the whole demo set in memory.
 *
 * @param {object} opts
 * @param {Array}  opts.assignments  course assignments (department populated with `code`)
 * @param {object} opts.config       feedback form (FeedbackConfig)
 * @param {Date}   [opts.now]
 * @param {number} [opts.seed]       random seed (same seed, same data)
 * @param {object} [opts.seriesByDepartment] series to use for "all series" assignments, by department id
 * @param {Set}    [opts.takenRolls] rolls that already exist
 * @param {string} [opts.passwordHash]
 * @returns {{ students: object[], feedbacks: object[], logs: object[], courses: object[] }}
 */
function buildDemoSet({
  assignments, config, now = new Date(), seed = Date.now(), seriesByDepartment = {},
  takenRolls = new Set(), passwordHash = 'x', perCourse = STUDENTS_PER_COURSE,
}) {
  const rng = mulberry32(seed);
  const bank = new CommentBank(rng);
  const nextName = nameMaker(rng);
  const nowMs = new Date(now).getTime();

  // Profiles: a sessional course gets the lab/facilities profile, the others follow PROFILE_ORDER.
  const profileOf = new Map();
  const remaining = [...PROFILE_ORDER];
  const takeProfile = (preferred) => {
    if (remaining.length === 0) return PROFILE_ORDER[profileOf.size % PROFILE_ORDER.length];
    const i = Math.max(0, remaining.indexOf(preferred));
    return remaining.splice(i, 1)[0];
  };
  assignments.filter(isLabCourse).forEach(a => profileOf.set(idOf(a), takeProfile('facilities')));
  assignments.filter(a => !isLabCourse(a)).forEach(a => profileOf.set(idOf(a), takeProfile()));

  // Students: one cohort of `perCourse` students per department + series.
  const specificSeries = {};
  assignments.forEach(a => {
    const s = assignmentSeries(a);
    if (s) specificSeries[idOf(a.department)] = specificSeries[idOf(a.department)] || s;
  });
  const fallbackSeries = String(new Date(nowMs).getFullYear() - 4).slice(-2);
  const cohortKeyOf = (a) => {
    const dept = idOf(a.department);
    const series = assignmentSeries(a) || specificSeries[dept] || seriesByDepartment[dept] || fallbackSeries;
    return { key: `${dept}:${series}`, dept, series, code: a.department?.code };
  };

  const cohorts = new Map();
  const students = [];
  for (const a of assignments) {
    const c = cohortKeyOf(a);
    if (cohorts.has(c.key)) continue;
    const deptDigits = ROLL_DIGITS_BY_CODE[c.code] || '99';
    const members = [];
    let serial = FIRST_SERIAL;
    while (members.length < perCourse) {
      const roll = `${c.series}${deptDigits}${String(serial).padStart(3, '0')}`;
      serial++;
      if (takenRolls.has(roll)) continue;
      const student = {
        _id: new mongoose.Types.ObjectId(),
        roll,
        name: nextName(),
        email: `${roll}@student.ruet.ac.bd`,
        password: passwordHash,
        department: c.dept,
        series: c.series,
        isVerified: true,
        isDemo: true,
        // When this student sits down to give feedback (0..1 through the feedback window).
        session: rng(),
        attitude: normal(rng) * 0.55,
      };
      members.push(student);
      students.push(student);
    }
    cohorts.set(c.key, members);
  }

  // Feedback.
  const cc = questionsOf(config.courseContent);
  const coQ = questionsOf(config.coSection);
  const fac = questionsOf(config.facilities);
  const ct = questionsOf(config.courseTeacher);
  const custom = (config.customSections || []).map(s => ({ ...s, qs: questionsOf(s) })).filter(s => s.qs.length > 0);

  const feedbacks = [];
  const logs = [];
  const courses = [];
  assignments.forEach((a, courseIndex) => {
    const profileName = profileOf.get(idOf(a));
    const p = PROFILES[profileName];
    const lab = isLabCourse(a);
    const members = cohorts.get(cohortKeyOf(a).key);

    // Feedback window: the last 9 days before the deadline (or now), not before the course was assigned.
    const deadline = a.feedbackDeadline ? new Date(a.feedbackDeadline).getTime() : NaN;
    const end = Math.min(nowMs - 10 * 60 * 1000, Number.isFinite(deadline) ? deadline - 30 * 60 * 1000 : Infinity);
    let start = Math.max(end - 9 * DAY, a.createdAt ? new Date(a.createdAt).getTime() + 30 * 60 * 1000 : -Infinity);
    if (end - start < 6 * 60 * 60 * 1000) start = end - 6 * 60 * 60 * 1000;

    // Which feedbacks get which comments (every feedback gets at least one).
    const order = shuffle(members.map((_, i) => i), rng);
    const nTeacher = Math.min(TEACHER_COMMENTS, order.length);
    const withTeacher = new Set(order.slice(0, nTeacher));
    const rest = order.slice(nTeacher);
    const half = Math.ceil(rest.length / 2);
    const withContent = new Set(rest.slice(0, half));
    const withFacilities = new Set(rest.slice(half));
    const teacherOnes = shuffle([...withTeacher], rng);
    teacherOnes.slice(0, EXTRA_CONTENT).forEach(i => withContent.add(i));
    const extraFac = profileName === 'facilities' ? EXTRA_FACILITIES_FOCUS : EXTRA_FACILITIES;
    teacherOnes.slice(EXTRA_CONTENT, EXTRA_CONTENT + extraFac).forEach(i => withFacilities.add(i));

    const teacherGroups = [
      lab ? TEXT.teacher.lab : null,
      p.comments ? TEXT.teacher[p.comments] : null,
      TEXT.teacher.general,
    ];
    const facilityGroups = lab
      ? [TEXT.facilities.lab, TEXT.facilities.classroom]
      : [TEXT.facilities.classroom];

    let sum = 0;
    members.forEach((s, i) => {
      const att = s.attitude + normal(rng) * 0.2;
      const teacherScore = clampScore(p.teacher + att + normal(rng) * 0.45);
      const contentScore = clampScore(p.content + 0.8 * att + normal(rng) * 0.5);
      const facilitiesScore = clampScore(p.facilities + 0.5 * att + normal(rng) * 0.6);
      const around = (base, spread = 0.45) => clampScore(base + normal(rng) * spread);

      const coFeedback = (a.courseOutcomes || []).map((co, idx) => {
        const coNumber = Number(co.coNumber) || idx + 1;
        const means = [p.co + 0.8 * att, (p.co + p.teacher) / 2 + 0.9 * att, p.assess + 0.8 * att];
        const responses = sectionResponses(coQ, (q) => clampScore((means[q] ?? p.co + att) + normal(rng) * 0.5),
          (tmpl) => resolveCOQuestionText(tmpl, coNumber));
        return {
          coNumber,
          coTitle: String(co.title || '').trim(),
          coDescription: String(co.description || '').trim(),
          responses,
          q1_contentAligned: responses[0]?.score,
          q2_methodsEffective: responses[1]?.score,
          q3_assessmentAppropriate: responses[2]?.score,
          comment: '',
        };
      });

      const ccResponses = sectionResponses(cc, (q) => (q === 0 ? contentScore : around(contentScore, 0.5)));
      const facResponses = sectionResponses(fac, (q) => (q === 0 ? facilitiesScore : around(facilitiesScore, 0.5)));
      const ctResponses = sectionResponses(ct, (q) => (q === 0 ? teacherScore : around(teacherScore, 0.4)));
      const customSections = custom.map(sec => ({
        sectionId: sec.id,
        title: sec.title,
        scaleType: sec.scaleType === 'rating' ? 'rating' : 'likert',
        responses: sectionResponses(sec.qs, () => clampScore((p.teacher + p.content) / 2 + att + normal(rng) * 0.5)),
        comment: '',
      }));

      let teacherComment = withTeacher.has(i) ? bank.pick(teacherGroups, bucketFor(teacherScore, rng)) : null;
      let contentComment = withContent.has(i) ? bank.pick([TEXT.content], bucketFor(contentScore, rng)) : null;
      let facilitiesComment = withFacilities.has(i) ? bank.pick(facilityGroups, bucketFor(facilitiesScore, rng)) : null;
      if (!teacherComment && !contentComment && !facilitiesComment) {
        teacherComment = bank.pick(teacherGroups, bucketFor(teacherScore, rng));
        if (!teacherComment) contentComment = bank.pick([TEXT.content], bucketFor(contentScore, rng));
        if (!teacherComment && !contentComment) facilitiesComment = bank.pick(facilityGroups, bucketFor(facilitiesScore, rng));
      }

      // Students give feedback for all their courses in one sitting, a few minutes apart.
      const at = new Date(Math.round(start + s.session * (end - start) + courseIndex * (2 + rng() * 6) * 60 * 1000));
      const createdAt = at.getTime() > end ? new Date(end - rng() * 60 * 60 * 1000) : at;

      const feedback = {
        _id: new mongoose.Types.ObjectId(),
        isDemo: true,
        teacher: a.teacher?._id || a.teacher,
        department: a.department?._id || a.department,
        assignment: a._id,
        courseName: a.courseName,
        courseContentOrg: {
          responses: ccResponses,
          ...(ccResponses[0] ? { q1_upToDate: ccResponses[0].score } : {}),
          comment: contentComment || '',
        },
        coFeedback,
        academicFacilities: {
          responses: facResponses,
          ...(facResponses[0] ? { q1_infrastructure: facResponses[0].score } : {}),
          comment: facilitiesComment || '',
        },
        courseTeacherEval: {
          responses: ctResponses,
          ...(ctResponses[0] ? { rating: ctResponses[0].score } : {}),
          comment: teacherComment || '',
        },
        customSections,
        sentiment: null,
        nlp: { status: 'pending', attempts: 0 },
        createdAt,
        updatedAt: createdAt,
      };
      feedback.quality = { ...assessQuality(feedback), piiRedacted: 0 };
      sum += teacherScore;
      feedbacks.push(feedback);
      logs.push({ student: s._id, assignment: a._id, isDemo: true, createdAt, updatedAt: createdAt });
    });

    courses.push({
      assignment: idOf(a), courseCode: a.courseCode, courseName: a.courseName, profile: profileName, lab,
      feedbacks: members.length, avgTeacherRating: Math.round((sum / members.length) * 100) / 100,
    });
  });

  students.forEach(s => { delete s.session; delete s.attitude; });
  return { students, feedbacks, logs, courses };
}

// ── database ──

async function refreshTeacherStats(teacherIds) {
  for (const id of new Set(teacherIds.map(String))) {
    const all = await Feedback.find({ teacher: id }).lean();
    const agg = aggregateScores(all);
    await Teacher.findByIdAndUpdate(id, {
      avgRating: agg.avgRating,
      avgCourseContent: agg.avgCourseContent,
      avgFacilities: agg.avgFacilities,
      avgCOAttainment: agg.avgCOAttainment,
      avgCourseTeacher: agg.avgCourseTeacher,
      totalFeedbacks: all.length,
    });
  }
}

const escapeRegex = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Saved insight reports that may include demo comments (they are rebuilt on the next visit). */
async function clearSavedInsights(feedbacks) {
  const parts = new Set(['^admin:\\{\\}$']);
  feedbacks.forEach(f => {
    parts.add(escapeRegex(String(f.teacher)));
    parts.add(escapeRegex(String(f.department)));
    if (f.courseName) parts.add(escapeRegex(f.courseName));
  });
  await NlpInsight.deleteMany({ scope: { $regex: [...parts].join('|') } });
}

function httpError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

function suggestCourses(candidates) {
  // Prefer one batch (department + series) with the most assigned courses, newest first.
  const groups = new Map();
  candidates.forEach(c => {
    const key = `${c.department?._id || ''}:${c.series2 || 'all'}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(c);
  });
  const best = [...groups.values()].sort((x, y) => y.length - x.length)[0] || [];
  const picked = best.slice(0, MAX_COURSES);
  for (const c of candidates) {
    if (picked.length >= MAX_COURSES) break;
    if (!picked.includes(c)) picked.push(c);
  }
  return picked.map(c => c._id);
}

async function demoStatus() {
  const [students, feedbacks, byCourse, assignments] = await Promise.all([
    Student.countDocuments({ isDemo: true }),
    Feedback.countDocuments({ isDemo: true }),
    Feedback.aggregate([
      { $match: { isDemo: true } },
      { $group: { _id: '$assignment', count: { $sum: 1 } } },
    ]),
    CourseAssignment.find({ isActive: true })
      .populate('teacher', 'name')
      .populate('department', 'name code')
      .sort({ createdAt: -1 })
      .lean(),
  ]);

  const candidates = assignments
    .filter(a => a.teacher && a.department)
    .map(a => ({
      _id: String(a._id),
      courseCode: a.courseCode,
      courseName: a.courseName,
      series: a.series,
      series2: assignmentSeries(a),
      department: { _id: String(a.department._id), code: a.department.code },
      teacher: { _id: String(a.teacher._id), name: a.teacher.name },
      lab: isLabCourse(a),
    }));
  const byId = new Map(candidates.map(c => [c._id, c]));
  const courses = byCourse.map(c => {
    const a = byId.get(String(c._id));
    return {
      assignment: String(c._id),
      courseCode: a?.courseCode || '',
      courseName: a?.courseName || 'Course no longer assigned',
      teacher: a?.teacher?.name || '',
      feedbacks: c.count,
    };
  }).sort((x, y) => `${x.courseCode} ${x.courseName}`.localeCompare(`${y.courseCode} ${y.courseName}`));

  return {
    active: students > 0 || feedbacks > 0,
    students,
    feedbacks,
    courses,
    candidates,
    suggested: suggestCourses(candidates),
    perCourse: STUDENTS_PER_COURSE,
    maxCourses: MAX_COURSES,
  };
}

let busy = false;

/** Runs `fn` unless another demo-data change is in progress (prevents double clicks creating two sets). */
async function exclusive(fn) {
  if (busy) throw httpError(409, 'Demo data is being changed right now. Please wait a moment.');
  busy = true;
  try {
    return await fn();
  } finally {
    busy = false;
  }
}

/**
 * Adds demo students and their feedback for the given course assignments (1 to MAX_COURSES).
 * Refuses when demo data already exists, so every demo comment stays unique.
 */
function addDemoData({ assignmentIds, analyze = true, seed } = {}) {
  const ids = [...new Set((assignmentIds || []).map(String))];
  if (ids.length < 1 || ids.length > MAX_COURSES || !ids.every(id => mongoose.isValidObjectId(id))) {
    return Promise.reject(httpError(400, `Choose between 1 and ${MAX_COURSES} courses.`));
  }
  return exclusive(async () => {
    if (await Student.exists({ isDemo: true }) || await Feedback.exists({ isDemo: true })) {
      throw httpError(409, 'Demo data already exists. Remove it first.');
    }
    const found = await CourseAssignment.find({ _id: { $in: ids }, isActive: true })
      .populate('department', 'name code').lean();
    const assignments = ids.map(id => found.find(a => String(a._id) === id)).filter(Boolean);
    const teacherIds = [...new Set(assignments.map(a => String(a.teacher || '')))].filter(Boolean);
    if (assignments.length !== ids.length || assignments.some(a => !a.teacher || !a.department)
      || await Teacher.countDocuments({ _id: { $in: teacherIds } }) !== teacherIds.length) {
      throw httpError(400, 'Some of the chosen courses are no longer assigned. Refresh and try again.');
    }

    // "All series" courses use the series most students of that department are in.
    const seriesByDepartment = {};
    for (const deptId of new Set(assignments.map(a => idOf(a.department)))) {
      const [top] = await Student.aggregate([
        { $match: { department: new mongoose.Types.ObjectId(deptId), series: { $nin: ['', null] } } },
        { $group: { _id: '$series', n: { $sum: 1 } } },
        { $sort: { n: -1 } },
        { $limit: 1 },
      ]);
      if (top?._id) seriesByDepartment[deptId] = twoDigitSeries(top._id);
    }

    const config = await FeedbackConfig.getConfig();
    // Rolls with serial 181 and above that already exist are skipped.
    const existing = await Student.find({ roll: { $regex: '^\\d{4}(18[1-9]|19\\d|[2-9]\\d\\d)$' } }).select('roll').lean();
    const set = buildDemoSet({
      assignments,
      config: config.toObject(),
      seed: seed ?? crypto.randomInt(1, 2 ** 31 - 1),
      seriesByDepartment,
      takenRolls: new Set(existing.map(s => s.roll)),
      passwordHash: await bcrypt.hash(crypto.randomBytes(32).toString('hex'), 10),
    });
    if (await Student.exists({ email: { $in: set.students.map(s => s.email) } })) {
      throw httpError(409, 'Some demo e-mail addresses are already in use.');
    }

    try {
      // insertMany keeps the chosen submission times and skips the password hook (the hash is ready).
      await Student.insertMany(set.students);
      await Feedback.insertMany(set.feedbacks);
      await FeedbackLog.insertMany(set.logs);
    } catch (err) {
      await removeDemoRecords();
      throw err;
    }

    await refreshTeacherStats(teacherIds);
    await clearSavedInsights(set.feedbacks);

    let queued = 0;
    if (analyze) {
      const { analyzePending } = require('./feedbackIntelligence');
      queued = await analyzePending({ filter: { isDemo: true }, limit: set.feedbacks.length });
    }
    return { students: set.students.length, feedbacks: set.feedbacks.length, courses: set.courses, queued };
  });
}

async function removeDemoRecords() {
  const demoStudents = await Student.find({ isDemo: true }).select('_id').lean();
  const feedbacks = await Feedback.find({ isDemo: true }).select('teacher department courseName').lean();
  const [f, l, s] = await Promise.all([
    Feedback.deleteMany({ isDemo: true }),
    FeedbackLog.deleteMany({ $or: [{ isDemo: true }, { student: { $in: demoStudents.map(x => x._id) } }] }),
    Student.deleteMany({ isDemo: true }),
  ]);
  return { feedbacks, deleted: { students: s.deletedCount, feedbacks: f.deletedCount, logs: l.deletedCount } };
}

/** Deletes every demo student, demo feedback and demo submission log; real data is not touched. */
function removeDemoData() {
  return exclusive(async () => {
    const { feedbacks, deleted } = await removeDemoRecords();
    await refreshTeacherStats(feedbacks.map(f => f.teacher));
    await clearSavedInsights(feedbacks);
    return deleted;
  });
}

module.exports = {
  STUDENTS_PER_COURSE,
  MAX_COURSES,
  FIRST_SERIAL,
  PROFILES,
  isLabCourse,
  bucketFor,
  buildDemoSet,
  demoStatus,
  addDemoData,
  removeDemoData,
};
