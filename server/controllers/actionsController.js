/**
 * "You said, we did": teachers post what they changed because of student feedback;
 * students of the course see it; the admin sees every update.
 */
const mongoose = require('mongoose');
const CourseAction = require('../models/CourseAction');
const CourseAssignment = require('../models/CourseAssignment');
const Feedback = require('../models/Feedback');
const Student = require('../models/Student');
const { resolveStudentScope, seriesMatches } = require('../utils/rollUtils');
const { actionEffect } = require('../services/trends');
const { THEME_LABELS } = require('../services/feedbackIntelligence');

const isId = (v) => typeof v === 'string' && mongoose.Types.ObjectId.isValid(v);
const themeLabel = (t) => THEME_LABELS[t] || 'Other';
const pairKey = (teacher, courseName) => `${teacher?._id || teacher}|${courseName}`;

/** Checks the body of a create/update request; returns { value } or { error }. */
function validate(body, partial = false) {
  const value = {};
  const text = (v) => (typeof v === 'string' ? v.trim() : '');
  if (!partial || body.issue !== undefined) {
    const issue = text(body.issue);
    if (issue.length < 3 || issue.length > 200) return { error: 'Describe what students said in 3 to 200 characters.' };
    value.issue = issue;
  }
  if (!partial || body.action !== undefined) {
    const action = text(body.action);
    if (action.length < 3 || action.length > 600) return { error: 'Describe the change in 3 to 600 characters.' };
    value.action = action;
  }
  if (!partial || body.theme !== undefined) {
    const theme = body.theme || 'other';
    if (!CourseAction.THEMES.includes(theme)) return { error: 'Unknown theme.' };
    value.theme = theme;
  }
  if (!partial || body.status !== undefined) {
    const status = body.status || 'planned';
    if (!CourseAction.STATUSES.includes(status)) return { error: 'Status must be planned, in progress or done.' };
    value.status = status;
  }
  return { value };
}

function withEffects(actions, feedbacks) {
  const byPair = new Map();
  feedbacks.forEach(f => {
    const k = pairKey(f.teacher, f.courseName);
    if (!byPair.has(k)) byPair.set(k, []);
    byPair.get(k).push(f);
  });
  return actions.map(a => ({
    ...a,
    themeLabel: themeLabel(a.theme),
    effect: actionEffect(a, byPair.get(pairKey(a.teacher, a.courseName)) || []),
  }));
}

// ── teacher ──

// GET /api/teacher-auth/course-feedback/:courseName/actions
exports.listCourseActions = async (req, res) => {
  try {
    if (!req.teacherId) return res.status(400).json({ message: 'No teacher profile linked' });
    const filter = { teacher: req.teacherId, courseName: req.params.courseName };
    const [actions, feedbacks] = await Promise.all([
      CourseAction.find(filter).sort({ createdAt: -1 }).lean(),
      Feedback.find(filter).lean(),
    ]);
    res.json(withEffects(actions, feedbacks));
  } catch (error) {
    console.error('List actions error:', error);
    res.status(500).json({ message: 'Failed to load updates' });
  }
};

// POST /api/teacher-auth/course-feedback/:courseName/actions
exports.createCourseAction = async (req, res) => {
  try {
    if (!req.teacherId) return res.status(400).json({ message: 'No teacher profile linked' });
    const courseName = String(req.params.courseName || '').trim();
    const { value, error } = validate(req.body || {});
    if (error) return res.status(400).json({ message: error });

    // Only for a course this teacher actually teaches.
    const [assignment, feedback] = await Promise.all([
      CourseAssignment.findOne({ teacher: req.teacherId, courseName }).sort({ createdAt: -1 }).lean(),
      Feedback.findOne({ teacher: req.teacherId, courseName }).sort({ createdAt: -1 }).select('department').lean(),
    ]);
    if (!assignment && !feedback) return res.status(404).json({ message: 'You do not teach this course.' });

    const action = await CourseAction.create({
      ...value,
      teacher: req.teacherId,
      author: req.teacherUserId,
      courseName,
      courseCode: assignment?.courseCode || '',
      department: assignment?.department || feedback?.department,
      doneAt: value.status === 'done' ? new Date() : null,
    });
    res.status(201).json({ ...action.toObject(), themeLabel: themeLabel(action.theme), effect: null });
  } catch (error) {
    console.error('Create action error:', error);
    res.status(500).json({ message: 'Failed to save the update' });
  }
};

// PUT /api/teacher-auth/actions/:id
exports.updateCourseAction = async (req, res) => {
  try {
    if (!isId(req.params.id)) return res.status(404).json({ message: 'Update not found' });
    const action = await CourseAction.findOne({ _id: req.params.id, teacher: req.teacherId });
    if (!action) return res.status(404).json({ message: 'Update not found' });
    const { value, error } = validate(req.body || {}, true);
    if (error) return res.status(400).json({ message: error });
    if (value.status && value.status !== action.status) {
      action.doneAt = value.status === 'done' ? new Date() : null;
    }
    Object.assign(action, value);
    await action.save();
    const feedbacks = await Feedback.find({ teacher: action.teacher, courseName: action.courseName }).lean();
    res.json(withEffects([action.toObject()], feedbacks)[0]);
  } catch (error) {
    console.error('Update action error:', error);
    res.status(500).json({ message: 'Failed to update' });
  }
};

// DELETE /api/teacher-auth/actions/:id
exports.deleteCourseAction = async (req, res) => {
  try {
    if (!isId(req.params.id)) return res.status(404).json({ message: 'Update not found' });
    const deleted = await CourseAction.findOneAndDelete({ _id: req.params.id, teacher: req.teacherId });
    if (!deleted) return res.status(404).json({ message: 'Update not found' });
    res.json({ message: 'Update deleted' });
  } catch (error) {
    res.status(500).json({ message: 'Failed to delete' });
  }
};

// ── student ──

// GET /api/feedback/my-actions — updates for the courses assigned to the signed-in student
exports.listMyActions = async (req, res) => {
  try {
    const student = await Student.findById(req.studentId);
    if (!student) return res.status(401).json({ message: 'Your student account no longer exists.' });
    const { series, departmentId } = await resolveStudentScope(student);
    if (!departmentId || !series) return res.json([]);
    const assignments = (await CourseAssignment.find({ isActive: true, department: departmentId })
      .select('teacher courseName series').lean())
      .filter(a => a.teacher && seriesMatches(a.series, series));
    if (assignments.length === 0) return res.json([]);
    const actions = await CourseAction.find({ $or: assignments.map(a => ({ teacher: a.teacher, courseName: a.courseName })) })
      .populate('teacher', 'name designation')
      .sort({ updatedAt: -1 })
      .limit(60)
      .lean();
    res.json(actions.map(a => ({
      _id: a._id,
      courseName: a.courseName,
      courseCode: a.courseCode,
      teacher: a.teacher ? { name: a.teacher.name, designation: a.teacher.designation } : null,
      theme: a.theme,
      themeLabel: themeLabel(a.theme),
      issue: a.issue,
      action: a.action,
      status: a.status,
      doneAt: a.doneAt,
      createdAt: a.createdAt,
      updatedAt: a.updatedAt,
    })));
  } catch (error) {
    console.error('Student actions error:', error);
    res.status(500).json({ message: 'Failed to load updates' });
  }
};

// ── admin ──

// GET /api/admin/actions?department=
exports.adminListActions = async (req, res) => {
  try {
    const filter = isId(req.query.department) ? { department: req.query.department } : {};
    const actions = await CourseAction.find(filter)
      .populate('teacher', 'name designation')
      .populate('department', 'name code')
      .sort({ updatedAt: -1 })
      .limit(300)
      .lean();
    const pairs = [...new Map(actions.map(a => [pairKey(a.teacher, a.courseName),
      { teacher: a.teacher?._id || a.teacher, courseName: a.courseName }])).values()];
    const feedbacks = pairs.length ? await Feedback.find({ $or: pairs }).lean() : [];
    // withEffects groups by the raw teacher id, so compare on ids.
    const list = withEffects(actions.map(a => ({ ...a, teacher: a.teacher?._id || a.teacher, teacherInfo: a.teacher })), feedbacks)
      .map(({ teacherInfo, ...a }) => ({ ...a, teacher: teacherInfo }));
    const counts = { planned: 0, in_progress: 0, done: 0 };
    list.forEach(a => { counts[a.status] = (counts[a.status] || 0) + 1; });
    res.json({ actions: list, counts });
  } catch (error) {
    console.error('Admin actions error:', error);
    res.status(500).json({ message: 'Failed to load updates' });
  }
};

// DELETE /api/admin/actions/:id — remove an inappropriate post
exports.adminDeleteAction = async (req, res) => {
  try {
    if (!isId(req.params.id)) return res.status(404).json({ message: 'Update not found' });
    const deleted = await CourseAction.findByIdAndDelete(req.params.id);
    if (!deleted) return res.status(404).json({ message: 'Update not found' });
    res.json({ message: 'Update deleted' });
  } catch (error) {
    res.status(500).json({ message: 'Failed to delete' });
  }
};
