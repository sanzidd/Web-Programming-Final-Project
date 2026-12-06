const mongoose = require('mongoose');

/**
 * "You said, we did": a change a teacher makes in response to student feedback.
 * Students of the course see these updates, so they know their feedback was read.
 * Nothing here identifies a student; the teacher writes the issue in their own words.
 */
const THEMES = ['teaching', 'pace', 'content', 'materials', 'assessment', 'lab', 'facilities',
  'punctuality', 'support', 'workload', 'other'];
const STATUSES = ['planned', 'in_progress', 'done'];

const courseActionSchema = new mongoose.Schema({
  teacher: { type: mongoose.Schema.Types.ObjectId, ref: 'Teacher', required: true },
  author: { type: mongoose.Schema.Types.ObjectId, ref: 'TeacherUser' },
  courseName: { type: String, required: true, trim: true },
  courseCode: { type: String, default: '', trim: true },
  // Department of the students taking the course (same meaning as Feedback.department).
  department: { type: mongoose.Schema.Types.ObjectId, ref: 'Department' },
  theme: { type: String, enum: THEMES, default: 'other' },
  issue: { type: String, required: true, trim: true, maxlength: 200 },   // "You said"
  action: { type: String, required: true, trim: true, maxlength: 600 },  // "We did"
  status: { type: String, enum: STATUSES, default: 'planned' },
  doneAt: { type: Date, default: null },
  // Added by the admin's "Demo Data" tool (removed with it).
  isDemo: { type: Boolean, select: false },
}, { timestamps: true });

courseActionSchema.index({ teacher: 1, courseName: 1, createdAt: -1 });
courseActionSchema.index({ department: 1, createdAt: -1 });

courseActionSchema.statics.THEMES = THEMES;
courseActionSchema.statics.STATUSES = STATUSES;

module.exports = mongoose.model('CourseAction', courseActionSchema);
