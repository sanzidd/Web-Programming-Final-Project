const mongoose = require('mongoose');

/**
 * Last course / department insights report produced by the NLP service.
 * Shown (marked as "last saved") while the service is asleep or unreachable.
 */
const nlpInsightSchema = new mongoose.Schema({
  scope: { type: String, required: true, unique: true },   // e.g. 'teacher:<id>:<course>'
  key: { type: String, required: true },                   // changes when the feedback set changes
  data: { type: mongoose.Schema.Types.Mixed, required: true },
}, { timestamps: true });

module.exports = mongoose.model('NlpInsight', nlpInsightSchema);
