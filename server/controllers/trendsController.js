const mongoose = require('mongoose');
const Feedback = require('../models/Feedback');
const FeedbackLog = require('../models/FeedbackLog');
const CourseAssignment = require('../models/CourseAssignment');
const CourseAction = require('../models/CourseAction');
const Department = require('../models/Department');
const Student = require('../models/Student');
const Teacher = require('../models/Teacher');
const { seriesFromRoll, seriesMatches } = require('../utils/rollUtils');
const trends = require('../services/trends');

const isId = (v) => typeof v === 'string' && mongoose.Types.ObjectId.isValid(v);
const pairKey = (teacher, courseName) => `${teacher?._id || teacher}|${courseName}`;

/** Submitted and eligible students for open assignments that have a deadline. */
async function participationRows(assignments) {
  const open = assignments.filter(a => a.feedbackDeadline && CourseAssignment.isEffectiveSessionOpen(a));
  if (open.length === 0) return [];
  const deptIds = [...new Set(open.map(a => String(a.department?._id || a.department)))];
  const students = await Student.find({ department: { $in: deptIds } }).select('department roll').lean();
  const logs = await FeedbackLog.aggregate([
    { $match: { assignment: { $in: open.map(a => a._id) } } },
    { $group: { _id: '$assignment', n: { $sum: 1 } } },
  ]);
  const submitted = new Map(logs.map(l => [String(l._id), l.n]));
  return open.map(a => {
    const dept = String(a.department?._id || a.department);
    const eligible = students.filter(s => String(s.department) === dept &&
      seriesMatches(a.series, seriesFromRoll(s.roll))).length;
    return { assignment: a, eligible, submitted: submitted.get(String(a._id)) || 0 };
  });
}

/**
 * Alerts for many courses at once.
 * feedbacks: lean Feedback documents; actions: lean CourseAction documents;
 * assignments: lean CourseAssignment documents (teacher and department populated).
 */
async function alertsFor({ feedbacks, actions, assignments, now = new Date() }) {
  const teacherIds = [...new Set(feedbacks.map(f => String(f.teacher)))];
  const [teachers, departments] = await Promise.all([
    Teacher.find({ _id: { $in: teacherIds } }).select('name designation').lean(),
    Department.find().select('name code').lean(),
  ]);
  const teacherById = new Map(teachers.map(t => [String(t._id), t]));
  const deptById = new Map(departments.map(d => [String(d._id), d]));
  const codeByPair = new Map(assignments.map(a => [pairKey(a.teacher, a.courseName), a.courseCode]));
  const actionsByPair = new Map();
  actions.forEach(a => {
    const k = pairKey(a.teacher, a.courseName);
    if (!actionsByPair.has(k)) actionsByPair.set(k, []);
    actionsByPair.get(k).push(a);
  });

  const alerts = [];
  trends.groupByCourse(feedbacks).forEach(g => {
    const latest = g.feedbacks.reduce((m, f) => (new Date(f.createdAt) > new Date(m.createdAt) ? f : m));
    const t = teacherById.get(g.teacher);
    alerts.push(...trends.courseAlerts(g.feedbacks, actionsByPair.get(pairKey(g.teacher, g.courseName)) || [], {
      teacher: t ? { _id: t._id, name: t.name } : { _id: g.teacher, name: 'Unknown teacher' },
      courseName: g.courseName,
      courseCode: codeByPair.get(pairKey(g.teacher, g.courseName)) || '',
      department: deptById.get(String(latest.department)) || null,
      now,
    }));
  });
  alerts.push(...trends.participationAlerts(await participationRows(assignments), now));
  return trends.sortAlerts(alerts);
}

const assignmentQuery = (filter) => CourseAssignment.find({ isActive: true, ...filter })
  .populate('teacher', 'name').populate('department', 'name code').lean();

// GET /api/admin/alerts?department=
exports.adminAlerts = async (req, res) => {
  try {
    const filter = isId(req.query.department) ? { department: req.query.department } : {};
    const [feedbacks, actions, assignments] = await Promise.all([
      Feedback.find(filter).lean(),
      CourseAction.find(filter).lean(),
      assignmentQuery(filter),
    ]);
    const alerts = await alertsFor({ feedbacks, actions, assignments });
    res.json({
      alerts,
      counts: trends.countAlerts(alerts),
      terms: trends.termSeries(feedbacks),
      currentTerm: trends.termOf(new Date()).label,
      generatedAt: new Date(),
    });
  } catch (error) {
    console.error('Alerts error:', error);
    res.status(500).json({ message: 'Failed to build early warnings' });
  }
};

// GET /api/teacher-auth/alerts — every course of the signed-in teacher
exports.teacherAlerts = async (req, res) => {
  try {
    if (!req.teacherId) return res.status(400).json({ message: 'No teacher profile linked' });
    const filter = { teacher: req.teacherId };
    const [feedbacks, actions, assignments] = await Promise.all([
      Feedback.find(filter).lean(),
      CourseAction.find(filter).lean(),
      assignmentQuery(filter),
    ]);
    const alerts = await alertsFor({ feedbacks, actions, assignments });
    res.json({ alerts, counts: trends.countAlerts(alerts), generatedAt: new Date() });
  } catch (error) {
    console.error('Teacher alerts error:', error);
    res.status(500).json({ message: 'Failed to build early warnings' });
  }
};

// GET /api/teacher-auth/course-feedback/:courseName/trends
exports.teacherCourseTrends = async (req, res) => {
  try {
    if (!req.teacherId) return res.status(400).json({ message: 'No teacher profile linked' });
    const filter = { teacher: req.teacherId, courseName: req.params.courseName };
    const [feedbacks, actions, assignments] = await Promise.all([
      Feedback.find(filter).lean(),
      CourseAction.find(filter).lean(),
      assignmentQuery(filter),
    ]);
    const alerts = await alertsFor({ feedbacks, actions, assignments });
    res.json({
      terms: trends.termSeries(feedbacks),
      alerts,
      counts: trends.countAlerts(alerts),
      generatedAt: new Date(),
    });
  } catch (error) {
    console.error('Course trends error:', error);
    res.status(500).json({ message: 'Failed to load trends' });
  }
};
