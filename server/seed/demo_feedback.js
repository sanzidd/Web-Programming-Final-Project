/**
 * Demo feedback from the command line (the admin dashboard has the same tool under "Demo Data").
 *
 *   node seed/demo_feedback.js status
 *   node seed/demo_feedback.js add                  # the 5 suggested courses
 *   node seed/demo_feedback.js add <assignmentId>…  # up to 5 chosen courses
 *   node seed/demo_feedback.js remove
 *
 * Uses MONGO_URI from the environment or server/.env. Comments are analysed by Feedback
 * Intelligence the next time the server starts (or with "Re-analyse" on the admin dashboard).
 */
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env'), quiet: true });
const mongoose = require('mongoose');
const { demoStatus, addDemoData, removeDemoData } = require('../services/demoData');

const MONGO_URI = process.env.MONGO_URI || 'mongodb://localhost:27017/ruet-feedback';

async function main() {
  const [command = 'status', ...args] = process.argv.slice(2);
  await mongoose.connect(MONGO_URI);
  const status = await demoStatus();

  if (command === 'status') {
    console.log(status.active
      ? `Demo data: ${status.students} students, ${status.feedbacks} feedbacks `
        + `(${status.pastFeedbacks} from the previous term), ${status.actions} teacher updates`
      : 'No demo data.');
    status.courses.forEach(c => console.log(
      `  ${c.courseCode} ${c.courseName} (${c.teacher}): ${c.feedbacks} this term, ${c.pastFeedbacks} previous term`));
    if (!status.active) {
      console.log('Suggested courses:');
      status.suggested.forEach(id => {
        const c = status.candidates.find(x => x._id === id);
        console.log(`  ${id}  ${c.courseCode} ${c.courseName}, series ${c.series}, ${c.teacher.name}`);
      });
    }
  } else if (command === 'add') {
    const ids = args.length ? args : status.suggested;
    const result = await addDemoData({ assignmentIds: ids, analyze: false });
    console.log(`Added ${result.feedbacks} feedbacks from ${result.students} demo students, `
      + `${result.pastFeedbacks} from the previous term and ${result.actions} teacher updates:`);
    result.courses.forEach(c => console.log(
      `  ${c.courseCode} ${c.courseName}: ${c.feedbacks} feedbacks (${c.pastFeedbacks} previous term), teacher rating ${c.avgTeacherRating}`));
  } else if (command === 'remove') {
    const deleted = await removeDemoData();
    console.log(`Removed ${deleted.students} demo students, ${deleted.feedbacks} feedbacks, ${deleted.logs} submission logs `
      + `and ${deleted.actions} teacher updates.`);
  } else {
    console.log('Usage: node seed/demo_feedback.js status | add [assignmentId …] | remove');
    process.exitCode = 1;
  }
}

main()
  .catch(err => { console.error(err.message); process.exitCode = 1; })
  .finally(() => mongoose.disconnect());
