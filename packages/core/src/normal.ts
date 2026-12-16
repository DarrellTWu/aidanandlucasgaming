// Standard normal helpers and a closed-form bivariate tail, used for same-game-parlay correlation.
// Deterministic and allocation-light so they are safe at request time (no Monte Carlo).

/** Abramowitz & Stegun 7.1.26 (max abs error ~1.5e-7). */
function erf(x: number): number {
  const sign = x < 0 ? -1 : 1;
  const ax = Math.abs(x);
  const t = 1 / (1 + 0.3275911 * ax);
  const poly = ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t;
  return sign * (1 - poly * Math.exp(-ax * ax));
}

export const normalCdf = (z: number): number => 0.5 * (1 + erf(z / Math.SQRT2));
export const normalPdf = (z: number): number => Math.exp(-0.5 * z * z) / Math.sqrt(2 * Math.PI);

/** Inverse standard normal CDF (Acklam's rational approximation, relative error < 1.2e-9). */
export function normalQuantile(p: number): number {
  if (!(p > 0 && p < 1)) throw new RangeError(`Probability must be in (0, 1): ${p}`);
  const a = [-3.969683028665376e1, 2.209460984245205e2, -2.759285104469687e2, 1.38357751867269e2, -3.066479806614716e1, 2.506628277459239];
  const b = [-5.447609879822406e1, 1.615858368580409e2, -1.556989798598866e2, 6.680131188771972e1, -1.328068155288572e1];
  const c = [-7.784894002430293e-3, -3.223964580411365e-1, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
  const d = [7.784695709041462e-3, 3.224671290700398e-1, 2.445134137142996, 3.754408661907416];
  const lo = 0.02425;
  if (p < lo) {
    const q = Math.sqrt(-2 * Math.log(p));
    return (((((c[0]! * q + c[1]!) * q + c[2]!) * q + c[3]!) * q + c[4]!) * q + c[5]!) / ((((d[0]! * q + d[1]!) * q + d[2]!) * q + d[3]!) * q + 1);
  }
  if (p > 1 - lo) {
    const q = Math.sqrt(-2 * Math.log(1 - p));
    return -(((((c[0]! * q + c[1]!) * q + c[2]!) * q + c[3]!) * q + c[4]!) * q + c[5]!) / ((((d[0]! * q + d[1]!) * q + d[2]!) * q + d[3]!) * q + 1);
  }
  const q = p - 0.5;
  const r = q * q;
  return ((((((a[0]! * r + a[1]!) * r + a[2]!) * r + a[3]!) * r + a[4]!) * r + a[5]!) * q) / (((((b[0]! * r + b[1]!) * r + b[2]!) * r + b[3]!) * r + b[4]!) * r + 1);
}

const SERIES_TERMS = 40;

/**
 * Joint probability that two standard normals X, Y with correlation `rho` both exceed their
 * thresholds, given the two marginal probabilities pA = P(X > a), pB = P(Y > b).
 * Uses the tetrachoric series
 *   P = pA pB + phi(a) phi(b) * sum_{n>=1} rho^n / n! * He_{n-1}(a) He_{n-1}(b)
 * (He = probabilists' Hermite polynomials). |rho| >= 0.995 uses the exact Frechet bound instead.
 */
export function bivariateJointProbability(pA: number, pB: number, rho: number): number {
  if (rho === 0) return pA * pB;
  if (rho >= 0.995) return Math.min(pA, pB);
  if (rho <= -0.995) return Math.max(0, pA + pB - 1);
  const a = normalQuantile(1 - pA);
  const b = normalQuantile(1 - pB);
  let heA0 = 1;
  let heA1 = a;
  let heB0 = 1;
  let heB1 = b;
  let rhoN = 1;
  let factorial = 1;
  let sum = 0;
  for (let n = 1; n <= SERIES_TERMS; n++) {
    rhoN *= rho;
    factorial *= n;
    sum += (rhoN / factorial) * heA0 * heB0;
    // advance He_{n-1} -> He_n
    const nextA = a * heA1 - n * heA0;
    const nextB = b * heB1 - n * heB0;
    heA0 = heA1;
    heA1 = nextA;
    heB0 = heB1;
    heB1 = nextB;
  }
  const joint = pA * pB + normalPdf(a) * normalPdf(b) * sum;
  return Math.min(Math.min(pA, pB), Math.max(Math.max(0, pA + pB - 1), joint));
}
