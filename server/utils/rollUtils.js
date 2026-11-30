/**
 * Helpers for RUET roll numbers.
 *
 * A RUET roll such as 2204040 is made of:
 *   - digits 1-2  : series (22)
 *   - digits 3-4  : department code (04 = ETE)
 *   - digits 5-7  : serial number
 *
 * The roll is the only identity field a student cannot freely choose, so
 * series and department are derived from it wherever eligibility matters.
 */
const Department = require('../models/Department');

const DEPT_CODE_BY_ROLL_DIGITS = {
  '01': 'CE', '02': 'EEE', '03': 'ME', '04': 'ETE', '05': 'CSE',
  '06': 'IPE', '07': 'MTE', '08': 'MSE', '09': 'CHE', '10': 'CME',
  '11': 'URP', '12': 'BECM', '13': 'ARCH'
};

/** Series (2 digits) encoded in the roll, or '' if the roll is too short. */
function seriesFromRoll(roll) {
  const r = String(roll || '').trim();
  return /^\d{2}/.test(r) ? r.substring(0, 2) : '';
}

/** Department code (e.g. 'ETE') encoded in the roll, or null if unknown. */
function deptCodeFromRoll(roll) {
  const r = String(roll || '').trim();
  if (!/^\d{4}/.test(r)) return null;
  return DEPT_CODE_BY_ROLL_DIGITS[r.substring(2, 4)] || null;
}

/** Department document encoded in the roll, or null if it cannot be resolved. */
async function departmentFromRoll(roll) {
  const code = deptCodeFromRoll(roll);
  if (!code) return null;
  return Department.findOne({ code });
}

/** Normalise any series spelling ("22", "2022", "Series 22", "'22") to two digits. */
function twoDigitSeries(series) {
  const digits = String(series || '').replace(/\D/g, '');
  return digits.length >= 2 ? digits.slice(-2) : '';
}

/** All stored spellings of a series that should match a student of that series. */
function seriesMatchVariants(inputSeries) {
  const base = ['all', 'All', '*', ''];
  const raw = String(inputSeries || '').trim();
  if (!raw) return base;
  const variants = new Set([...base, raw, raw.toLowerCase()]);
  const s2 = twoDigitSeries(raw);
  if (s2) {
    const s4 = `20${s2}`;
    [s2, s4, `Series ${s2}`, `series ${s2}`, `Series ${s4}`, `series ${s4}`, `'${s2}`, `Batch ${s2}`, `Batch ${s4}`]
      .forEach(v => variants.add(v));
  }
  return Array.from(variants);
}

/** True if an assignment's stored series applies to a student of series `studentSeries`. */
function seriesMatches(assignmentSeries, studentSeries) {
  const a = String(assignmentSeries || '').trim();
  if (['', 'all', '*'].includes(a.toLowerCase())) return true;
  const s2 = twoDigitSeries(studentSeries);
  if (!s2) return false;
  // Accept single values ("22", "2022", "Series 22") and lists ("22, 23").
  const tokens = a.match(/\d{2,4}/g) || [];
  return tokens.some(t => t.slice(-2) === s2);
}

/**
 * Resolve the series and department that decide which courses a student may review.
 * The roll wins over the stored profile fields whenever it can be decoded.
 */
async function resolveStudentScope(student) {
  const series = seriesFromRoll(student.roll) || twoDigitSeries(student.series);
  let departmentId = null;
  const rollDept = await departmentFromRoll(student.roll);
  if (rollDept) {
    departmentId = rollDept._id;
  } else if (student.department) {
    const exists = await Department.exists({ _id: student.department });
    if (exists) departmentId = student.department;
  }
  return { series, departmentId };
}

module.exports = {
  DEPT_CODE_BY_ROLL_DIGITS,
  seriesFromRoll,
  deptCodeFromRoll,
  departmentFromRoll,
  twoDigitSeries,
  seriesMatchVariants,
  seriesMatches,
  resolveStudentScope,
};
