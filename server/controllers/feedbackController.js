const mongoose = require('mongoose');
const Feedback = require('../models/Feedback');
const Teacher = require('../models/Teacher');
const FeedbackLog = require('../models/FeedbackLog');
const CourseAssignment = require('../models/CourseAssignment');
const FeedbackConfig = require('../models/FeedbackConfig');
const Student = require('../models/Student');
const ReviewSession = require('../models/ReviewSession');
const { aggregateScores } = require('../utils/feedbackScores');
const { resolveCOQuestionText } = require('../services/reportSectionBuilder');
const { resolveStudentScope, seriesFromRoll, seriesMatches } = require('../utils/rollUtils');
const { redactPII } = require('../utils/privacy');
const { assessQuality } = require('../utils/responseQuality');
const { queueAnalysis } = require('../services/feedbackIntelligence');

// Get current review session status (public/student accessible)
exports.getSessionStatus = async (req, res) => {
  try {
    const session = await ReviewSession.getCurrentSession();
    res.json({
      isOpen: session.isOpen,
      sessionName: session.sessionName,
      startDate: session.startDate,
      endDate: session.endDate,
      message: session.message,
      closedMessage: session.closedMessage
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// Public / Student endpoint to fetch active Admin-configured feedback questions
exports.getFeedbackQuestions = async (req, res) => {
  try {
    const config = await FeedbackConfig.getConfig();
    res.json(config);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// Get assignments eligible for current student
exports.getMyAssignments = async (req, res) => {
  try {
    const student = await Student.findById(req.studentId);
    if (!student) {
      return res.status(401).json({ message: 'Your student account no longer exists. Please register or log in again.' });
    }

    // Series and department come from the roll number, which the student cannot change.
    const { series, departmentId } = await resolveStudentScope(student);
    const rollSeries = seriesFromRoll(student.roll);
    const needsSync = (departmentId && String(student.department || '') !== String(departmentId)) ||
      (rollSeries && student.series !== rollSeries);
    if (needsSync) {
      if (departmentId) student.department = departmentId;
      if (rollSeries) student.series = rollSeries;
      await student.save();
    }

    let assignments = [];
    if (departmentId && series) {
      const candidates = await CourseAssignment.find({ isActive: true, department: departmentId })
        .populate('department', 'name code')
        .populate('teacherDepartment', 'name code')
        .populate({
          path: 'teacher',
          select: 'name designation email courses department',
          populate: { path: 'department', select: 'name code' }
        })
        .sort({ courseCode: 1, courseName: 1 });
      assignments = candidates.filter(a => a.teacher && seriesMatches(a.series, series));
    }

    const feedbackLogs = await FeedbackLog.find({ student: req.studentId }).select('assignment');
    const reviewedAssignmentIds = new Set(
      feedbackLogs
        .filter(log => log && log.assignment)
        .map(log => log.assignment.toString())
    );

    const assignmentsWithStatus = assignments.map(a => {
      const obj = a.toObject();
      const isDeadlinePassed = CourseAssignment.isDeadlinePassed(obj);
      const effectiveOpen = CourseAssignment.isEffectiveSessionOpen(obj);
      return {
        ...obj,
        feedbackDeadline: obj.feedbackDeadline || null,
        isDeadlinePassed,
        manualSessionOpen: obj.isReviewSessionOpen !== false,
        isReviewSessionOpen: effectiveOpen,
        alreadyReviewed: reviewedAssignmentIds.has(a._id.toString())
      };
    });

    res.json(assignmentsWithStatus);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

function isRating(v) {
  const n = Number(v);
  return Number.isInteger(n) && n >= 1 && n <= 5;
}

function normalizeSectionResponses(configuredQuestions, submittedResponses, legacyFallbacks = [], formatText = null) {
  const questions = (configuredQuestions || []).filter(q => q && String(q.text || '').trim());
  const submitted = Array.isArray(submittedResponses) ? submittedResponses : [];
  const normalized = [];

  for (let idx = 0; idx < questions.length; idx++) {
    const q = questions[idx];
    const resolvedText = formatText ? formatText(q.text, idx) : String(q.text).trim();
    const byId = submitted.find(r => r && r.questionId === q.id);
    const byIdx = submitted[idx];
    const rawScore = byId?.score !== undefined
      ? byId.score
      : (byIdx?.score !== undefined ? byIdx.score : legacyFallbacks[idx]);

    if (!isRating(rawScore)) {
      return {
        valid: false,
        message: `Please answer: "${resolvedText}"`
      };
    }

    normalized.push({
      questionId: q.id || `q_${idx + 1}`,
      questionText: resolvedText,
      score: Number(rawScore)
    });
  }

  return { valid: true, responses: normalized };
}

// Submit feedback (student auth required, but feedback itself is anonymous)
exports.submitFeedback = async (req, res) => {
  try {
    const globalSession = await ReviewSession.getCurrentSession();
    if (!globalSession.isOpen) {
      return res.status(403).json({
        message: globalSession.closedMessage || 'The feedback evaluation period is currently closed.',
        isClosed: true
      });
    }

    const {
      assignmentId,
      teacher,
      courseName,
      courseContentOrg = {},
      coFeedback = [],
      academicFacilities = {},
      courseTeacherEval = {},
      customSections = []
    } = req.body || {};

    // The student must still exist: a token issued before the account was deleted is not enough.
    const student = await Student.findById(req.studentId);
    if (!student) {
      return res.status(401).json({ message: 'Your student account no longer exists. Please register or log in again.' });
    }
    const { series, departmentId } = await resolveStudentScope(student);

    // Resolve the course assignment this feedback is about.
    let targetAssignment = null;
    if (assignmentId) {
      if (!mongoose.isValidObjectId(assignmentId)) {
        return res.status(400).json({ message: 'Invalid course assignment.' });
      }
      targetAssignment = await CourseAssignment.findById(assignmentId);
    } else if (teacher && courseName && mongoose.isValidObjectId(teacher)) {
      const candidates = await CourseAssignment.find({ isActive: true, teacher, courseName: String(courseName).trim(), department: departmentId });
      targetAssignment = candidates.find(c => seriesMatches(c.series, series)) || null;
    }

    // Eligibility: active, same department as the student, and the student's series.
    const eligible = targetAssignment && targetAssignment.isActive &&
      departmentId && String(targetAssignment.department) === String(departmentId) &&
      seriesMatches(targetAssignment.series, series);
    if (!eligible) {
      return res.status(403).json({ message: 'You are not eligible to review this course/teacher because it is not assigned to your department and series.' });
    }
    if (CourseAssignment.isDeadlinePassed(targetAssignment)) {
      return res.status(403).json({
        message: 'The feedback deadline for this course has passed. The review session is closed.',
        isClosed: true,
        isDeadlinePassed: true
      });
    }
    if (targetAssignment.isReviewSessionOpen === false) {
      return res.status(403).json({ message: 'The feedback session for this course is currently closed.', isClosed: true });
    }

    const cfg = await FeedbackConfig.getConfig();
    const clean = (v) => (typeof v === 'string' ? v.trim() : '');
    // Comments are stored without personal details (e-mail, phone, roll number, name).
    let piiRedacted = 0;
    const cleanComment = (v) => {
      const { text, count } = redactPII(clean(v));
      piiRedacted += count;
      return text;
    };

    // 1. Validate Course Content section
    const ccCheck = normalizeSectionResponses(
      cfg.courseContent?.questions,
      courseContentOrg?.responses,
      [courseContentOrg?.q1_upToDate]
    );
    if (!ccCheck.valid) {
      return res.status(400).json({ message: ccCheck.message });
    }

    // 2. Validate CO section(s): every CO of the assignment must be answered.
    const coQuestions = (cfg.coSection?.questions || []).filter(q => q && String(q.text || '').trim());
    const assignmentCOs = Array.isArray(targetAssignment.courseOutcomes) ? targetAssignment.courseOutcomes : [];
    const submittedCOList = Array.isArray(coFeedback) ? coFeedback : [];
    const normalizedCOs = [];

    if (coQuestions.length > 0) {
      for (let idx = 0; idx < assignmentCOs.length; idx++) {
        const assignmentCO = assignmentCOs[idx];
        const coNum = Number(assignmentCO.coNumber) || idx + 1;
        const submitted = submittedCOList.find(c => c && Number(c.coNumber) === coNum) || {};
        const coCheck = normalizeSectionResponses(
          coQuestions,
          submitted.responses,
          [submitted.q1_contentAligned, submitted.q2_methodsEffective, submitted.q3_assessmentAppropriate],
          (tmpl) => resolveCOQuestionText(tmpl, coNum)
        );
        if (!coCheck.valid) {
          return res.status(400).json({ message: `CO${coNum}: ${coCheck.message}` });
        }
        normalizedCOs.push({
          coNumber: coNum,
          coTitle: clean(assignmentCO.title),
          coDescription: clean(assignmentCO.description),
          responses: coCheck.responses,
          q1_contentAligned: coCheck.responses[0]?.score,
          q2_methodsEffective: coCheck.responses[1]?.score,
          q3_assessmentAppropriate: coCheck.responses[2]?.score,
          comment: cleanComment(submitted.comment)
        });
      }
    }

    // 3. Validate Facilities section
    const facCheck = normalizeSectionResponses(
      cfg.facilities?.questions,
      academicFacilities?.responses,
      [academicFacilities?.q1_infrastructure]
    );
    if (!facCheck.valid) {
      return res.status(400).json({ message: facCheck.message });
    }

    // 4. Validate Course Teacher section
    const ctCheck = normalizeSectionResponses(
      cfg.courseTeacher?.questions,
      courseTeacherEval?.responses,
      [courseTeacherEval?.rating]
    );
    if (!ctCheck.valid) {
      return res.status(400).json({ message: ctCheck.message });
    }

    // 5. Validate Custom Sections (if Admin added any)
    const normalizedCustomSections = [];
    const submittedCustomList = Array.isArray(customSections) ? customSections : [];
    for (const cfgSec of (cfg.customSections || [])) {
      const qs = (cfgSec.questions || []).filter(q => q && String(q.text || '').trim());
      if (qs.length === 0) continue;
      const submittedSec = submittedCustomList.find(s => s && s.sectionId === cfgSec.id) || {};
      const customCheck = normalizeSectionResponses(qs, submittedSec.responses, []);
      if (!customCheck.valid) {
        return res.status(400).json({ message: `${cfgSec.title}: ${customCheck.message}` });
      }
      normalizedCustomSections.push({
        sectionId: cfgSec.id,
        title: cfgSec.title,
        scaleType: cfgSec.scaleType === 'rating' ? 'rating' : 'likert',
        responses: customCheck.responses,
        comment: cleanComment(submittedSec.comment)
      });
    }

    // Duplicate prevention. The unique (student, assignment) index makes this atomic,
    // so two simultaneous submissions cannot both succeed.
    let log;
    try {
      log = await FeedbackLog.create({ student: student._id, assignment: targetAssignment._id });
    } catch (err) {
      if (err && err.code === 11000) {
        return res.status(409).json({ message: 'You have already submitted feedback for this course' });
      }
      throw err;
    }

    const contentComment = cleanComment(courseContentOrg?.comment);
    const facilitiesComment = cleanComment(academicFacilities?.comment);
    const teacherComment = cleanComment(courseTeacherEval?.comment);

    // Teacher, department and course always come from the verified assignment, never from the client.
    let feedback;
    try {
      const quality = assessQuality({
        courseContentOrg: { responses: ccCheck.responses },
        coFeedback: normalizedCOs,
        academicFacilities: { responses: facCheck.responses },
        courseTeacherEval: { responses: ctCheck.responses },
        customSections: normalizedCustomSections,
      });
      quality.piiRedacted = piiRedacted;
      feedback = await Feedback.create({
        quality,
        teacher: targetAssignment.teacher,
        department: targetAssignment.department,
        assignment: targetAssignment._id,
        courseName: targetAssignment.courseName,
        courseContentOrg: {
          responses: ccCheck.responses,
          ...(ccCheck.responses[0] ? { q1_upToDate: ccCheck.responses[0].score } : {}),
          comment: contentComment,
        },
        coFeedback: normalizedCOs,
        academicFacilities: {
          responses: facCheck.responses,
          ...(facCheck.responses[0] ? { q1_infrastructure: facCheck.responses[0].score } : {}),
          comment: facilitiesComment,
        },
        courseTeacherEval: {
          responses: ctCheck.responses,
          ...(ctCheck.responses[0] ? { rating: ctCheck.responses[0].score } : {}),
          comment: teacherComment,
        },
        customSections: normalizedCustomSections,
        sentiment: null,
        nlp: { status: 'pending', attempts: 0 },
      });
    } catch (err) {
      // Do not leave the student locked out if the feedback itself could not be saved.
      await FeedbackLog.deleteOne({ _id: log._id }).catch(() => {});
      throw err;
    }

    const allFeedbacks = await Feedback.find({ teacher: targetAssignment.teacher }).lean();
    const agg = aggregateScores(allFeedbacks);

    await Teacher.findByIdAndUpdate(targetAssignment.teacher, {
      avgRating: agg.avgRating,
      avgCourseContent: agg.avgCourseContent,
      avgFacilities: agg.avgFacilities,
      avgCOAttainment: agg.avgCOAttainment,
      avgCourseTeacher: agg.avgCourseTeacher,
      totalFeedbacks: allFeedbacks.length,
    });

    // Sentiment, themes and abuse check run in the background; the student does not wait.
    queueAnalysis(feedback._id);

    res.status(201).json({ message: 'Feedback submitted successfully!', feedbackId: feedback._id });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// Get all feedbacks (admin only, paginated)
exports.getFeedbacks = async (req, res) => {
  try {
    const page = parseInt(req.query.page) || 1;
    const limit = parseInt(req.query.limit) || 20;
    const skip = (page - 1) * limit;

    const filter = {};
    if (req.query.department) filter.department = req.query.department;
    if (req.query.teacher) filter.teacher = req.query.teacher;
    if (req.query.sentiment) filter.sentiment = req.query.sentiment;

    const [feedbacks, total] = await Promise.all([
      Feedback.find(filter)
        .populate('teacher', 'name designation')
        .populate('department', 'name code')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit),
      Feedback.countDocuments(filter),
    ]);

    res.json({
      feedbacks,
      pagination: {
        page,
        limit,
        total,
        pages: Math.ceil(total / limit),
      },
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// Get feedbacks for a specific teacher
exports.getTeacherFeedbacks = async (req, res) => {
  try {
    const feedbacks = await Feedback.find({ teacher: req.params.teacherId })
      .populate('department', 'name code')
      .sort({ createdAt: -1 });
    res.json(feedbacks);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};
