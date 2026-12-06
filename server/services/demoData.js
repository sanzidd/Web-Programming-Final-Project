/**
 * Demo feedback: realistic feedback from demo students, for showing the system to others.
 *
 *  - buildDemoSet(): pure generator (no database), used by the functions below and by the tests.
 *  - demoStatus() / addDemoData() / removeDemoData(): read, create and delete the demo set.
 *
 * Besides this term's feedback, the set holds the previous term's feedback for the same courses and
 * "You said, we did" updates from their teachers, so the early warnings have a previous term
 * to compare with (see STORIES).
 *
 * Demo students, feedback, submission logs and teacher updates carry `isDemo: true`, so they can be removed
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
const CourseAction = require('../models/CourseAction');
const TEXT = require('../seed/demoContent');
const STORY_TEXT = require('../seed/demoStories');

const STUDENTS_PER_COURSE = 60;
const MAX_COURSES = 5;
const FIRST_SERIAL = 181;
const DAY = 24 * 60 * 60 * 1000;
const HALF_YEAR = 182 * DAY;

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

/**
 * Course stories: how each course did in the previous term (an earlier batch of students) and
 * the share of commenting students who complain about one theme. Together with the teacher
 * updates in seed/demoStories.js they give the early warnings a real department would see,
 * because services/trends.js compares every course with its previous term:
 *   clear       too fast last term; the teacher slowed down and complaints fell ("change worked")
 *   fast        well rated last term, too fast this term (rating dropped, new issue)
 *   exams       exam complaints last term; a change was made, but students still raise them
 *   dry         much the same as last term
 *   facilities  lab (or classroom) problems in both terms (widespread issue)
 */
const STORIES = {
  clear: {
    past: { teacher: 3.5, content: 3.8, co: 3.6, assess: 3.7, facilities: 3.6 },
    pastIssues: { pace: 0.42, materials: 0.15 },
    issues: {},
  },
  fast: {
    past: { teacher: 4.6, content: 4.4, co: 4.4, assess: 4.2, facilities: 3.9 },
    pastIssues: {},
    issues: { pace: 0.3 },
  },
  exams: {
    past: { teacher: 3.9, content: 3.6, co: 3.5, assess: 2.8, facilities: 3.5 },
    pastIssues: { assessment: 0.33 },
    issues: { assessment: 0.28 },
  },
  dry: {
    past: { teacher: 3.4, content: 3.5, co: 3.4, assess: 3.6, facilities: 3.4 },
    pastIssues: {},
    issues: {},
  },
  facilities: {
    past: { teacher: 4.0, content: 3.9, co: 3.8, assess: 3.8, facilities: 2.6 },
    pastIssues: { equipment: 0.38 },
    issues: { equipment: 0.34 },
  },
};

// Per course this term: 40 teacher comments, the other 20 feedbacks get a content or facilities
// comment, plus a few students who write in more than one box.
const TEACHER_COMMENTS = 40;
const EXTRA_CONTENT = 3;
const EXTRA_FACILITIES = 3;
const EXTRA_FACILITIES_FOCUS = 9;

// Previous term: fewer responses, and not everyone wrote a comment.
const PAST_RESPONSES = [40, 48];
const PAST_COMMENT_RATE = [0.6, 0.7];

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

/** Where complaints about a story theme are written on the form, and the comments for them. */
function issueSource(theme, lab) {
  if (theme === 'pace') return { box: 'teacher', groups: [STORY_TEXT.issues.pace, TEXT.teacher.fast] };
  if (theme === 'assessment') return { box: 'teacher', groups: [STORY_TEXT.issues.assessment, TEXT.teacher.exams] };
  if (theme === 'materials') return { box: 'content', groups: [STORY_TEXT.issues.materials, TEXT.content] };
  return lab
    ? { box: 'facilities', groups: [STORY_TEXT.issues.lab, TEXT.facilities.lab] }
    : { box: 'facilities', groups: [STORY_TEXT.issues.classroom, TEXT.facilities.classroom] };
}

/**
 * Which comment boxes each respondent writes in: Map(index -> Set of 'teacher' | 'content' | 'facilities').
 * `writers` comment; most of them on the teacher, the rest on the content or the facilities,
 * and a few in two boxes.
 */
function boxPlan({ writers, teacherCount, extraContent, extraFacilities, rng }) {
  const boxes = new Map(writers.map(i => [i, new Set()]));
  const toTeacher = writers.slice(0, teacherCount);
  const rest = writers.slice(teacherCount);
  const half = Math.ceil(rest.length / 2);
  toTeacher.forEach(i => boxes.get(i).add('teacher'));
  rest.slice(0, half).forEach(i => boxes.get(i).add('content'));
  rest.slice(half).forEach(i => boxes.get(i).add('facilities'));
  const twice = shuffle(toTeacher, rng);
  twice.slice(0, extraContent).forEach(i => boxes.get(i).add('content'));
  twice.slice(extraContent, extraContent + extraFacilities).forEach(i => boxes.get(i).add('facilities'));
  return boxes;
}

/**
 * Feedback for one offering of a course: this term's (one per demo student) or the previous term's.
 *
 * @param {object}   o
 * @param {object[]} o.people   one per response: { attitude, session (0..1 through the window) }
 * @param {Map}      o.boxes    from boxPlan(); people missing from it write no comment
 * @param {object}   o.issues   { theme: share of the commenting students who complain about it }
 * @param {object}   o.groups   comment lists for the 'teacher', 'content' and 'facilities' boxes
 * @param {Set}      o.seen     signatures of the feedbacks made so far (keeps every feedback different)
 */
function offeringFeedback(o) {
  const { a, p, lab, people, boxes, issues, window, groups, bank, rng, form, courseIndex, assignmentId, seen } = o;

  const scores = people.map(person => {
    const att = person.attitude + normal(rng) * 0.2;
    return {
      att,
      teacher: clampScore(p.teacher + att + normal(rng) * 0.45),
      content: clampScore(p.content + 0.8 * att + normal(rng) * 0.5),
      facilities: clampScore(p.facilities + 0.5 * att + normal(rng) * 0.6),
    };
  });

  // Complaints about the story's theme come from the students who rated that part lowest;
  // a complaint never comes with a top rating.
  const issueOf = new Map();
  const writers = [...boxes.keys()];
  Object.entries(issues || {}).forEach(([theme, share]) => {
    const src = issueSource(theme, lab);
    writers.filter(i => !issueOf.has(i))
      .map(i => ({ i, s: scores[i][src.box], r: rng() }))
      .sort((x, y) => x.s - y.s || x.r - y.r)
      .slice(0, Math.round(share * writers.length))
      .forEach(({ i }) => {
        const s = scores[i];
        if (s[src.box] >= 4) {
          s[src.box] = 3;
          s.att -= 0.3;
        }
        const text = bank.pick(src.groups, s[src.box] <= 2 ? 'negative' : 'mixed');
        if (text) {
          issueOf.set(i, { box: src.box, text });
          boxes.get(i).add(src.box);
        }
      });
  });

  const { cc, coQ, fac, ct, custom } = form;
  const feedbacks = [];
  people.forEach((person, i) => {
    const s = scores[i];
    const mine = boxes.get(i);
    const issue = issueOf.get(i);
    const pick = (box, score) => {
      if (issue?.box === box) return issue.text;
      return mine?.has(box) ? bank.pick(groups[box], bucketFor(score, rng)) : null;
    };
    let teacherComment = pick('teacher', s.teacher);
    let contentComment = pick('content', s.content);
    let facilitiesComment = pick('facilities', s.facilities);
    if (mine && !teacherComment && !contentComment && !facilitiesComment) {
      teacherComment = bank.pick(groups.teacher, bucketFor(s.teacher, rng));
      if (!teacherComment) contentComment = bank.pick(groups.content, bucketFor(s.content, rng));
      if (!teacherComment && !contentComment) facilitiesComment = bank.pick(groups.facilities, bucketFor(s.facilities, rng));
    }
    let commentKey = [teacherComment, contentComment, facilitiesComment].map(t => t || '').join('|');

    // Ratings. A feedback without comments that repeats another one (all 5s, say) is drawn again,
    // and if that does not help, the student writes a comment.
    let parts;
    for (let attempt = 0; attempt < 20; attempt++) {
      const around = (base, spread) => clampScore(base + normal(rng) * spread);
      const coFeedback = (a.courseOutcomes || []).map((co, idx) => {
        const coNumber = Number(co.coNumber) || idx + 1;
        const means = [p.co + 0.8 * s.att, (p.co + p.teacher) / 2 + 0.9 * s.att, p.assess + 0.8 * s.att];
        const responses = sectionResponses(coQ, (q) => clampScore((means[q] ?? p.co + s.att) + normal(rng) * 0.5),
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
      parts = {
        coFeedback,
        cc: sectionResponses(cc, (q) => (q === 0 ? s.content : around(s.content, 0.5))),
        fac: sectionResponses(fac, (q) => (q === 0 ? s.facilities : around(s.facilities, 0.5))),
        ct: sectionResponses(ct, (q) => (q === 0 ? s.teacher : around(s.teacher, 0.4))),
        custom: custom.map(sec => ({
          sectionId: sec.id,
          title: sec.title,
          scaleType: sec.scaleType === 'rating' ? 'rating' : 'likert',
          responses: sectionResponses(sec.qs, () => clampScore((p.teacher + p.content) / 2 + s.att + normal(rng) * 0.5)),
          comment: '',
        })),
      };
      const scoresKey = [parts.cc, parts.fac, parts.ct, ...parts.coFeedback.map(c => c.responses), ...parts.custom.map(c => c.responses)]
        .map(list => list.map(r => r.score).join('')).join('/');
      if (commentKey === '||' && attempt >= 4 && seen.has(`${commentKey}|${scoresKey}`)) {
        teacherComment = bank.pick(groups.teacher, bucketFor(s.teacher, rng));
        commentKey = `${teacherComment || ''}||`;
      }
      const signature = `${commentKey}|${scoresKey}`;
      if (!seen.has(signature) || commentKey !== '||') {
        seen.add(signature);
        break;
      }
    }

    // Students give feedback for all their courses in one sitting, a few minutes apart.
    const at = new Date(Math.round(window.start + person.session * (window.end - window.start)
      + courseIndex * (2 + rng() * 6) * 60 * 1000));
    const createdAt = at.getTime() > window.end ? new Date(window.end - rng() * 60 * 60 * 1000) : at;

    const feedback = {
      _id: new mongoose.Types.ObjectId(),
      isDemo: true,
      teacher: a.teacher?._id || a.teacher,
      department: a.department?._id || a.department,
      assignment: assignmentId,
      courseName: a.courseName,
      courseContentOrg: {
        responses: parts.cc,
        ...(parts.cc[0] ? { q1_upToDate: parts.cc[0].score } : {}),
        comment: contentComment || '',
      },
      coFeedback: parts.coFeedback,
      academicFacilities: {
        responses: parts.fac,
        ...(parts.fac[0] ? { q1_infrastructure: parts.fac[0].score } : {}),
        comment: facilitiesComment || '',
      },
      courseTeacherEval: {
        responses: parts.ct,
        ...(parts.ct[0] ? { rating: parts.ct[0].score } : {}),
        comment: teacherComment || '',
      },
      customSections: parts.custom,
      sentiment: null,
      nlp: { status: 'pending', attempts: 0 },
      createdAt,
      updatedAt: createdAt,
    };
    feedback.quality = { ...assessQuality(feedback), piiRedacted: 0 };
    feedbacks.push(feedback);
  });
  const avgTeacherRating = Math.round((scores.reduce((sum, x) => sum + x.teacher, 0) / scores.length) * 100) / 100;
  return { feedbacks, avgTeacherRating };
}

/** Start of the half-year term (Jan-Jun or Jul-Dec, as in services/trends.js) that contains `ms`. */
function termStart(ms) {
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth() < 6 ? 0 : 6, 1).getTime();
}

/**
 * The feedback window of the course's previous offering: about half a year earlier, always in
 * the term just before this one (so it is the term the early warnings compare with).
 */
function previousTermWindow({ start, end }, jitter) {
  const len = end - start;
  const thisTerm = termStart(end);
  const prevTerm = termStart(thisTerm - DAY);
  const pastEnd = Math.min(Math.max(end - HALF_YEAR - jitter, prevTerm + len + DAY), thisTerm - DAY);
  return { start: pastEnd - len, end: pastEnd };
}

/**
 * "You said, we did" updates for one course. Updates about last term's feedback were posted
 * after it (the "done" ones were finished well before this term's feedback, so this term's
 * feedback shows whether they worked); the others were posted in the last few days.
 */
function demoActions({ a, profileName, lab, window, nowMs, rng }) {
  const key = profileName === 'facilities' ? (lab ? 'lab' : 'classroom') : profileName;
  const at = (ms) => new Date(Math.round(ms));
  return (STORY_TEXT.actions[key] || []).map(t => {
    let createdAt; let updatedAt; let doneAt = null;
    if (t.when === 'this_term') {
      createdAt = Math.min(nowMs - 60 * 60 * 1000, Math.max(window.start + 6 * 60 * 60 * 1000, nowMs - (6 + rng() * 48) * 60 * 60 * 1000));
      updatedAt = t.status === 'planned' ? createdAt : Math.min(nowMs - 30 * 60 * 1000, createdAt + rng() * 20 * 60 * 60 * 1000);
    } else if (t.status === 'done') {
      doneAt = window.start - (40 + rng() * 30) * DAY;
      createdAt = doneAt - (15 + rng() * 20) * DAY;
      updatedAt = doneAt;
    } else {
      // Still open: posted early and last updated before the finished ones.
      createdAt = window.start - (110 + rng() * 30) * DAY;
      updatedAt = t.status === 'planned' ? createdAt : window.start - (80 + rng() * 15) * DAY;
    }
    return {
      _id: new mongoose.Types.ObjectId(),
      isDemo: true,
      teacher: a.teacher?._id || a.teacher,
      courseName: a.courseName,
      courseCode: a.courseCode || '',
      department: a.department?._id || a.department,
      theme: t.theme,
      issue: t.issue,
      action: t.action,
      status: t.status,
      doneAt: doneAt === null ? null : at(doneAt),
      createdAt: at(createdAt),
      updatedAt: at(updatedAt),
    };
  });
}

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
 * @returns {{ students: object[], feedbacks: object[], pastFeedbacks: object[], logs: object[],
 *   actions: object[], courses: object[] }}  feedbacks: this term's; pastFeedbacks: the previous term's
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

  // Feedback form.
  const form = {
    cc: questionsOf(config.courseContent),
    coQ: questionsOf(config.coSection),
    fac: questionsOf(config.facilities),
    ct: questionsOf(config.courseTeacher),
    custom: (config.customSections || []).map(s => ({ ...s, qs: questionsOf(s) })).filter(s => s.qs.length > 0),
  };

  const jitter = Math.floor(rng() * 10) * DAY;   // the previous offering, about half a year back
  const seen = new Set();
  const feedbacks = [];
  const pastFeedbacks = [];
  const logs = [];
  const actions = [];
  const courses = [];
  const plans = assignments.map((a, courseIndex) => {
    const profileName = profileOf.get(idOf(a));
    // Feedback window: the last 9 days before the deadline (or now), not before the course was assigned.
    const deadline = a.feedbackDeadline ? new Date(a.feedbackDeadline).getTime() : NaN;
    const end = Math.min(nowMs - 10 * 60 * 1000, Number.isFinite(deadline) ? deadline - 30 * 60 * 1000 : Infinity);
    let start = Math.max(end - 9 * DAY, a.createdAt ? new Date(a.createdAt).getTime() + 30 * 60 * 1000 : -Infinity);
    if (end - start < 6 * 60 * 60 * 1000) start = end - 6 * 60 * 60 * 1000;
    // All of it in one term, since the early warnings compare whole terms.
    start = Math.max(start, Math.min(termStart(end) + 60 * 60 * 1000, end - 60 * 60 * 1000));
    return { a, courseIndex, profileName, p: PROFILES[profileName], story: STORIES[profileName], lab: isLabCourse(a), window: { start, end } };
  });

  // This term first, so its comments come from the main lists.
  plans.forEach(({ a, courseIndex, profileName, p, story, lab, window }) => {
    const members = cohorts.get(cohortKeyOf(a).key);
    const writers = shuffle(members.map((_, i) => i), rng);
    const boxes = boxPlan({
      writers,
      teacherCount: Math.min(TEACHER_COMMENTS, writers.length),
      extraContent: EXTRA_CONTENT,
      extraFacilities: profileName === 'facilities' ? EXTRA_FACILITIES_FOCUS : EXTRA_FACILITIES,
      rng,
    });
    const groups = {
      teacher: [lab ? TEXT.teacher.lab : null, p.comments ? TEXT.teacher[p.comments] : null, TEXT.teacher.general],
      content: [TEXT.content],
      facilities: lab ? [TEXT.facilities.lab, TEXT.facilities.classroom] : [TEXT.facilities.classroom],
    };
    const out = offeringFeedback({
      a, p, lab, people: members, boxes, issues: story.issues, window, groups, bank, rng, form, courseIndex,
      assignmentId: a._id, seen,
    });
    out.feedbacks.forEach((f, i) => {
      feedbacks.push(f);
      logs.push({ student: members[i]._id, assignment: a._id, isDemo: true, createdAt: f.createdAt, updatedAt: f.createdAt });
    });
    courses.push({
      assignment: idOf(a), courseCode: a.courseCode, courseName: a.courseName, profile: profileName, lab,
      feedbacks: members.length, avgTeacherRating: out.avgTeacherRating,
    });
  });

  // Previous term: anonymous feedback only (no student accounts), linked to that term's assignment
  // rather than this term's, so this term's course reports do not include it.
  plans.forEach(({ a, courseIndex, profileName, story, lab, window }, k) => {
    const n = PAST_RESPONSES[0] + Math.floor(rng() * (PAST_RESPONSES[1] - PAST_RESPONSES[0] + 1));
    const people = Array.from({ length: n }, () => ({ attitude: normal(rng) * 0.55, session: rng() }));
    const rate = PAST_COMMENT_RATE[0] + rng() * (PAST_COMMENT_RATE[1] - PAST_COMMENT_RATE[0]);
    const writers = shuffle(people.map((_, i) => i), rng).slice(0, Math.round(n * rate));
    const boxes = boxPlan({
      writers,
      teacherCount: Math.round(writers.length * 0.65),
      extraContent: 2,
      extraFacilities: profileName === 'facilities' ? 4 : 2,
      rng,
    });
    const past = STORY_TEXT.past;
    const groups = {
      teacher: [past.teacher, TEXT.teacher.general],
      content: [past.content, TEXT.content],
      facilities: lab
        ? [past.facilities.lab, past.facilities.classroom, TEXT.facilities.lab, TEXT.facilities.classroom]
        : [past.facilities.classroom, TEXT.facilities.classroom],
    };
    const out = offeringFeedback({
      a, p: story.past, lab, people, boxes, issues: story.pastIssues, bank, rng, form, courseIndex, groups,
      window: previousTermWindow(window, jitter),
      assignmentId: new mongoose.Types.ObjectId(), seen,
    });
    pastFeedbacks.push(...out.feedbacks);
    courses[k].pastFeedbacks = n;
    actions.push(...demoActions({ a, profileName, lab, window, nowMs, rng }));
  });

  students.forEach(s => { delete s.session; delete s.attitude; });
  return { students, feedbacks, pastFeedbacks, logs, actions, courses };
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
  const [students, feedbacks, actions, byCourse, assignments] = await Promise.all([
    Student.countDocuments({ isDemo: true }),
    Feedback.countDocuments({ isDemo: true }),
    CourseAction.countDocuments({ isDemo: true }),
    Feedback.aggregate([
      { $match: { isDemo: true } },
      { $group: { _id: { assignment: '$assignment', teacher: '$teacher', courseName: '$courseName' }, count: { $sum: 1 } } },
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
  // Demo feedback of a course that is assigned now is this term's; the rest is from the previous
  // term (or from a course that is no longer assigned).
  const pairOf = (g) => `${g.teacher}|${g.courseName}`;
  const current = byCourse.filter(g => byId.has(String(g._id.assignment)));
  const earlier = byCourse.filter(g => !byId.has(String(g._id.assignment)));
  const courses = current.map(({ _id: g, count }) => {
    const a = byId.get(String(g.assignment));
    return {
      assignment: String(g.assignment),
      courseCode: a.courseCode || '',
      courseName: a.courseName,
      teacher: a.teacher?.name || '',
      feedbacks: count,
      pastFeedbacks: earlier.filter(e => pairOf(e._id) === pairOf(g)).reduce((n, e) => n + e.count, 0),
    };
  }).sort((x, y) => `${x.courseCode} ${x.courseName}`.localeCompare(`${y.courseCode} ${y.courseName}`));

  return {
    active: students > 0 || feedbacks > 0 || actions > 0,
    students,
    feedbacks,
    pastFeedbacks: earlier.reduce((n, e) => n + e.count, 0),
    actions,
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
    if (await Student.exists({ isDemo: true }) || await Feedback.exists({ isDemo: true })
      || await CourseAction.exists({ isDemo: true })) {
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

    const allFeedbacks = [...set.feedbacks, ...set.pastFeedbacks];
    try {
      // insertMany keeps the chosen dates and skips the password hook (the hash is ready).
      await Student.insertMany(set.students);
      await Feedback.insertMany(allFeedbacks);
      await FeedbackLog.insertMany(set.logs);
      await CourseAction.insertMany(set.actions);
    } catch (err) {
      await removeDemoRecords();
      throw err;
    }

    await refreshTeacherStats(teacherIds);
    await clearSavedInsights(allFeedbacks);

    let queued = 0;
    if (analyze) {
      const { analyzePending } = require('./feedbackIntelligence');
      queued = await analyzePending({ filter: { isDemo: true }, limit: allFeedbacks.length });
    }
    return {
      students: set.students.length,
      feedbacks: set.feedbacks.length,
      pastFeedbacks: set.pastFeedbacks.length,
      actions: set.actions.length,
      courses: set.courses,
      queued,
    };
  });
}

async function removeDemoRecords() {
  const demoStudents = await Student.find({ isDemo: true }).select('_id').lean();
  const feedbacks = await Feedback.find({ isDemo: true }).select('teacher department courseName').lean();
  const [f, l, s, c] = await Promise.all([
    Feedback.deleteMany({ isDemo: true }),
    FeedbackLog.deleteMany({ $or: [{ isDemo: true }, { student: { $in: demoStudents.map(x => x._id) } }] }),
    Student.deleteMany({ isDemo: true }),
    CourseAction.deleteMany({ isDemo: true }),
  ]);
  return {
    feedbacks,
    deleted: { students: s.deletedCount, feedbacks: f.deletedCount, logs: l.deletedCount, actions: c.deletedCount },
  };
}

/** Deletes every demo student, feedback, submission log and teacher update; real data is not touched. */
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
  STORIES,
  isLabCourse,
  bucketFor,
  buildDemoSet,
  demoStatus,
  addDemoData,
  removeDemoData,
};
