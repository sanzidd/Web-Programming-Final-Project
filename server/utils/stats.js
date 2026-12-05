/**
 * Small statistics helpers for the early-warning trends (no external packages).
 *
 *  - welchTest(a, b):  are two groups of ratings really different? (Welch's t-test, two-sided)
 *  - fisherExact(...): are two proportions really different? (Fisher's exact test, two-sided;
 *                      exact for the small class sizes we have, unlike a z-test)
 */

const LANCZOS = [
  676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059,
  12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7,
];

function lnGamma(z) {
  if (z < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * z)) - lnGamma(1 - z);
  const x0 = z - 1;
  let x = 0.99999999999980993;
  for (let i = 0; i < LANCZOS.length; i++) x += LANCZOS[i] / (x0 + i + 1);
  const t = x0 + 7.5;
  return 0.5 * Math.log(2 * Math.PI) + (x0 + 0.5) * Math.log(t) - t + Math.log(x);
}

// Continued fraction for the incomplete beta function (Numerical Recipes, betacf).
function betaContinuedFraction(a, b, x) {
  const FPMIN = 1e-300;
  const qab = a + b; const qap = a + 1; const qam = a - 1;
  let c = 1;
  let d = 1 - (qab * x) / qap;
  if (Math.abs(d) < FPMIN) d = FPMIN;
  d = 1 / d;
  let h = d;
  for (let m = 1; m <= 300; m++) {
    const m2 = 2 * m;
    let aa = (m * (b - m) * x) / ((qam + m2) * (a + m2));
    d = 1 + aa * d; if (Math.abs(d) < FPMIN) d = FPMIN;
    c = 1 + aa / c; if (Math.abs(c) < FPMIN) c = FPMIN;
    d = 1 / d; h *= d * c;
    aa = (-(a + m) * (qab + m) * x) / ((a + m2) * (qap + m2));
    d = 1 + aa * d; if (Math.abs(d) < FPMIN) d = FPMIN;
    c = 1 + aa / c; if (Math.abs(c) < FPMIN) c = FPMIN;
    d = 1 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < 3e-14) break;
  }
  return h;
}

/** Regularised incomplete beta function I_x(a, b). */
function incompleteBeta(a, b, x) {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const front = Math.exp(lnGamma(a + b) - lnGamma(a) - lnGamma(b) + a * Math.log(x) + b * Math.log(1 - x));
  return x < (a + 1) / (a + b + 2)
    ? (front * betaContinuedFraction(a, b, x)) / a
    : 1 - (front * betaContinuedFraction(b, a, 1 - x)) / b;
}

/** Two-sided p-value of Student's t with `df` degrees of freedom. */
function tTwoSidedP(t, df) {
  if (!Number.isFinite(t)) return 0;
  return incompleteBeta(df / 2, 0.5, df / (df + t * t));
}

function meanVar(values) {
  const n = values.length;
  const mean = values.reduce((s, v) => s + v, 0) / n;
  const variance = n > 1 ? values.reduce((s, v) => s + (v - mean) ** 2, 0) / (n - 1) : 0;
  return { n, mean, variance };
}

/**
 * Welch's t-test (unequal variances). Returns { diff, t, df, p } where diff = mean(b) - mean(a),
 * or null when either group has fewer than 2 values.
 */
function welchTest(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length < 2 || b.length < 2) return null;
  const A = meanVar(a);
  const B = meanVar(b);
  const diff = B.mean - A.mean;
  const se2 = A.variance / A.n + B.variance / B.n;
  if (se2 === 0) return { diff, t: diff === 0 ? 0 : Infinity, df: A.n + B.n - 2, p: diff === 0 ? 1 : 0 };
  const t = diff / Math.sqrt(se2);
  const df = (se2 * se2) /
    ((A.variance / A.n) ** 2 / (A.n - 1) + (B.variance / B.n) ** 2 / (B.n - 1));
  return { diff, t, df, p: tTwoSidedP(Math.abs(t), df) };
}

const lnChoose = (n, k) => lnGamma(n + 1) - lnGamma(k + 1) - lnGamma(n - k + 1);

/**
 * Fisher's exact test, two-sided, for k1 "hits" out of n1 against k2 out of n2.
 * Returns the p-value (1 when either group is empty).
 */
function fisherExact(k1, n1, k2, n2) {
  if (n1 <= 0 || n2 <= 0) return 1;
  const hits = k1 + k2;
  const total = n1 + n2;
  const lnDenominator = lnChoose(total, hits);
  const prob = (x) => Math.exp(lnChoose(n1, x) + lnChoose(n2, hits - x) - lnDenominator);
  const observed = prob(k1);
  let p = 0;
  for (let x = Math.max(0, hits - n2); x <= Math.min(n1, hits); x++) {
    const px = prob(x);
    if (px <= observed * (1 + 1e-7)) p += px;
  }
  return Math.min(1, p);
}

module.exports = { welchTest, fisherExact, tTwoSidedP, incompleteBeta, lnGamma };
