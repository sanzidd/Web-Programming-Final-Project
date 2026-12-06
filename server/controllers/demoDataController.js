const { demoStatus, addDemoData, removeDemoData } = require('../services/demoData');

const fail = (res, error, fallback) => {
  if (!error.status) console.error(`${fallback}:`, error);
  res.status(error.status || 500).json({ message: error.status ? error.message : fallback });
};

// GET /api/admin/demo-data: whether demo data exists, and the courses it can be added to
exports.getDemoData = async (req, res) => {
  try {
    res.json(await demoStatus());
  } catch (error) {
    fail(res, error, 'Could not load the demo data status');
  }
};

// POST /api/admin/demo-data { assignmentIds: [...] }
exports.createDemoData = async (req, res) => {
  try {
    const ids = Array.isArray(req.body?.assignmentIds) ? req.body.assignmentIds : [];
    const result = await addDemoData({ assignmentIds: ids });
    res.status(201).json({
      ...result,
      message: `Added ${result.feedbacks} demo feedbacks from ${result.students} demo students, `
        + `${result.pastFeedbacks} from the previous term and ${result.actions} teacher updates.`,
    });
  } catch (error) {
    fail(res, error, 'Could not add the demo data');
  }
};

// DELETE /api/admin/demo-data
exports.deleteDemoData = async (req, res) => {
  try {
    const deleted = await removeDemoData();
    res.json({
      ...deleted,
      message: `Removed ${deleted.feedbacks} demo feedbacks, ${deleted.students} demo students `
        + `and ${deleted.actions} teacher updates.`,
    });
  } catch (error) {
    fail(res, error, 'Could not remove the demo data');
  }
};
