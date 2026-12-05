const mongoose = require('mongoose');
const Feedback = require('../models/Feedback');
const CourseAssignment = require('../models/CourseAssignment');
const nlp = require('../services/nlpClient');
const { buildInsights, analyzePending, reanalyzeAll } = require('../services/feedbackIntelligence');

const isId = (v) => typeof v === 'string' && mongoose.Types.ObjectId.isValid(v);

function filterFromQuery(q) {
  const filter = {};
  if (isId(q.department)) filter.department = q.department;
  if (isId(q.teacher)) filter.teacher = q.teacher;
  if (typeof q.courseName === 'string' && q.courseName.trim()) filter.courseName = q.courseName.trim();
  return filter;
}

// GET /api/admin/insights?department=&teacher=&courseName=&assignment=
exports.getInsights = async (req, res) => {
  try {
    let filter = filterFromQuery(req.query);
    if (isId(req.query.assignment)) {
      const assignment = await CourseAssignment.findById(req.query.assignment).lean();
      if (!assignment) return res.status(404).json({ message: 'Assignment not found' });
      filter = Feedback.filterForAssignment(assignment);
    }
    const feedbacks = await Feedback.find(filter).lean();
    const scope = `admin:${JSON.stringify(filter)}`;
    res.json(await buildInsights(feedbacks, scope));
  } catch (error) {
    console.error('Insights error:', error);
    res.status(500).json({ message: 'Failed to build feedback insights' });
  }
};

// GET /api/admin/nlp/status
exports.getNlpStatus = async (req, res) => {
  try {
    const counts = await Feedback.aggregate([{ $group: { _id: { $ifNull: ['$nlp.status', 'pending'] }, n: { $sum: 1 } } }]);
    const analysis = { done: 0, pending: 0, failed: 0, no_text: 0 };
    counts.forEach(c => { analysis[c._id || 'pending'] = (analysis[c._id || 'pending'] || 0) + c.n; });
    let service = null;
    if (nlp.isConfigured()) {
      try {
        service = await nlp.health(Number(req.query.timeout) > 0 ? Math.min(Number(req.query.timeout), 60000) : 8000);
      } catch (err) {
        service = { status: 'unreachable', error: err.message };
      }
    }
    res.json({ ...nlp.status(), service, analysis });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// POST /api/admin/nlp/reanalyze  { scope: 'pending' | 'all' }
exports.reanalyze = async (req, res) => {
  try {
    if (!nlp.isConfigured()) {
      return res.status(400).json({ message: 'The NLP service is not configured (set NLP_SERVICE_URL on the server).' });
    }
    const all = req.body?.scope === 'all';
    const queued = all ? await reanalyzeAll() : await analyzePending({ limit: 1000 });
    res.json({ message: `${queued} feedback submission${queued === 1 ? '' : 's'} queued for analysis`, queued });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};
