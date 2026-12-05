/**
 * Response-quality checks that need no NLP.
 * "Straight-lining": the same rating for every question (e.g. all 5s), a common sign of a
 * hurried, careless response. Such responses are kept but counted separately.
 */
const MIN_QUESTIONS = 6;

function ratingScores(f) {
  const scores = [];
  const add = (responses) => (Array.isArray(responses) ? responses : []).forEach(r => {
    const n = Number(r?.score);
    if (n >= 1 && n <= 5) scores.push(n);
  });
  add(f.courseContentOrg?.responses);
  (f.coFeedback || []).forEach(co => add(co?.responses));
  add(f.academicFacilities?.responses);
  add(f.courseTeacherEval?.responses);
  (f.customSections || []).forEach(sec => add(sec?.responses));
  return scores;
}

function assessQuality(f) {
  const scores = ratingScores(f);
  const distinct = new Set(scores).size;
  return {
    ratingCount: scores.length,
    distinctRatings: distinct,
    straightLined: scores.length >= MIN_QUESTIONS && distinct === 1,
  };
}

module.exports = { assessQuality, ratingScores, MIN_QUESTIONS };
