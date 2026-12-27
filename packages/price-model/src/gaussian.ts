/**
 * A multivariate normal distribution fitted to rows with missing values, by
 * expectation-maximization. Given any of a row's columns, it says what to expect
 * of another, so one fit answers a query whichever facts are known. With every
 * column known it is ridge regression.
 */

/** null where a value is not known. */
export type Row = readonly (number | null)[];

export interface Gaussian {
  mean: number[];
  covariance: number[][];
}

/** Keeps a column that never varies, or repeats others, solvable. */
const JITTER = 1e-6;

/** The Cholesky factor of a symmetric positive-definite matrix. */
function cholesky(a: readonly number[][]): number[][] {
  const l = a.map(() => new Array<number>(a.length).fill(0));
  for (let i = 0; i < a.length; i++) {
    for (let j = 0; j <= i; j++) {
      let sum = a[i]![j]!;
      for (let k = 0; k < j; k++) sum -= l[i]![k]! * l[j]![k]!;
      if (i === j) {
        if (sum <= 0) throw new Error('matrix is not positive definite; raise ridgeLambda');
        l[i]![i] = Math.sqrt(sum);
      } else l[i]![j] = sum / l[j]![j]!;
    }
  }
  return l;
}

/** Solve L Lᵀ x = b. */
function solve(l: readonly number[][], b: readonly number[]): number[] {
  const n = b.length;
  const x = [...b];
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < i; k++) x[i]! -= l[i]![k]! * x[k]!;
    x[i]! /= l[i]![i]!;
  }
  for (let i = n - 1; i >= 0; i--) {
    for (let k = i + 1; k < n; k++) x[i]! -= l[k]![i]! * x[k]!;
    x[i]! /= l[i]![i]!;
  }
  return x;
}

/** How each of `targets` moves with each of the `known` columns. `ridge` shrinks it toward not at all. */
export function slopes({ covariance }: Gaussian, targets: readonly number[], known: readonly number[], ridge: number): number[][] {
  const l = cholesky(known.map((i) => known.map((j) => covariance[i]![j]! + (i === j ? ridge : 0))));
  return targets.map((t) => solve(l, known.map((i) => covariance[i]![t]!)));
}

/**
 * Fit to `rows`, each counted `weights` times. `ridge` is a variance added to every
 * known column. `start` is a fit to begin from: one to nearly the same rows needs few iterations.
 */
export function fitGaussian(rows: readonly Row[], weights: readonly number[], ridge: number, iterations: number, start?: Gaussian): Gaussian {
  const columns = rows[0]!.map((_, j) => j);
  const total = weights.reduce((a, b) => a + b, 0);
  let { mean, covariance } = start ?? independent(rows, weights);

  const patterns = new Map<string, number[]>();
  rows.forEach((row, i) => {
    const key = row.map((v) => (v === null ? '0' : '1')).join('');
    if (!patterns.has(key)) patterns.set(key, []);
    patterns.get(key)!.push(i);
  });
  const groups = [...patterns.values()].map((members) => ({
    members,
    weight: members.reduce((sum, i) => sum + weights[i]!, 0),
    known: columns.filter((j) => rows[members[0]!]![j] !== null),
    missing: columns.filter((j) => rows[members[0]!]![j] === null),
  }));

  for (let iteration = 0; iteration < iterations; iteration++) {
    const sums = columns.map(() => 0);
    const products = columns.map(() => columns.map(() => 0));
    for (const { members, weight, known, missing } of groups) {
      const slope = slopes({ mean, covariance }, missing, known, ridge);
      // What the known columns leave uncertain about the missing ones.
      missing.forEach((a, ai) => {
        for (const b of missing) {
          products[a]![b]! += weight * known.reduce((left, j, ji) => left - slope[ai]![ji]! * covariance[j]![b]!, covariance[a]![b]!);
        }
      });
      for (const i of members) {
        const filled = [...rows[i]!] as number[];
        missing.forEach((a, ai) => {
          filled[a] = known.reduce((v, j, ji) => v + slope[ai]![ji]! * (filled[j]! - mean[j]!), mean[a]!);
        });
        for (const a of columns) {
          const scaled = weights[i]! * filled[a]!;
          sums[a]! += scaled;
          const row = products[a]!;
          for (const b of columns) row[b]! += scaled * filled[b]!;
        }
      }
    }
    const next = sums.map((s) => s / total);
    covariance = products.map((row, a) => row.map((v, b) => v / total - next[a]! * next[b]! + (a === b ? JITTER : 0)));
    mean = next;
  }
  return { mean, covariance };
}

/** Each column's own mean and variance, as if none told anything about another. */
function independent(rows: readonly Row[], weights: readonly number[]): Gaussian {
  const moments = rows[0]!.map((_, j) => {
    let [n, sum, squares] = [0, 0, 0];
    rows.forEach((row, i) => {
      const v = row[j];
      if (v == null) return;
      n += weights[i]!;
      sum += weights[i]! * v;
      squares += weights[i]! * v * v;
    });
    const mean = n ? sum / n : 0;
    return { mean, variance: (n ? Math.max(0, squares / n - mean * mean) : 0) + JITTER };
  });
  return { mean: moments.map((m) => m.mean), covariance: moments.map((m, a) => moments.map((_, b) => (a === b ? m.variance : 0))) };
}
