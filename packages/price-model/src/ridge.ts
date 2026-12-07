/** Ridge regression by the normal equations; the models here have tens of features, so this is exact and fast. */

/** Solve A x = b for symmetric positive-definite A by Cholesky. */
export function solveSpd(a: number[][], b: number[]): number[] {
  const n = b.length;
  const l = Array.from({ length: n }, () => new Array<number>(n).fill(0));
  for (let i = 0; i < n; i++) {
    for (let j = 0; j <= i; j++) {
      let sum = a[i]![j]!;
      for (let k = 0; k < j; k++) sum -= l[i]![k]! * l[j]![k]!;
      if (i === j) {
        if (sum <= 0) throw new Error('matrix is not positive definite; raise ridgeLambda');
        l[i]![i] = Math.sqrt(sum);
      } else l[i]![j] = sum / l[j]![j]!;
    }
  }
  const y = new Array<number>(n).fill(0);
  for (let i = 0; i < n; i++) {
    let sum = b[i]!;
    for (let k = 0; k < i; k++) sum -= l[i]![k]! * y[k]!;
    y[i] = sum / l[i]![i]!;
  }
  const x = new Array<number>(n).fill(0);
  for (let i = n - 1; i >= 0; i--) {
    let sum = y[i]!;
    for (let k = i + 1; k < n; k++) sum -= l[k]![i]! * x[k]!;
    x[i] = sum / l[i]![i]!;
  }
  return x;
}

/**
 * Coefficients minimizing |y - X b|^2 + lambda |b[1:]|^2. Column 0 of X is
 * the intercept and is not penalized. A tiny penalty on the intercept keeps
 * the system solvable when lambda is 0 and columns are collinear.
 */
export function fitRidge(x: readonly number[][], y: readonly number[], lambda: number): number[] {
  const p = x[0]?.length ?? 0;
  const xtx = Array.from({ length: p }, () => new Array<number>(p).fill(0));
  const xty = new Array<number>(p).fill(0);
  for (let r = 0; r < x.length; r++) {
    const row = x[r]!;
    for (let i = 0; i < p; i++) {
      if (row[i] === 0) continue;
      xty[i]! += row[i]! * y[r]!;
      for (let j = 0; j <= i; j++) xtx[i]![j]! += row[i]! * row[j]!;
    }
  }
  for (let i = 0; i < p; i++) {
    for (let j = 0; j < i; j++) xtx[j]![i] = xtx[i]![j]!;
    xtx[i]![i]! += i === 0 ? 1e-9 : Math.max(lambda, 1e-6);
  }
  return solveSpd(xtx, xty);
}

export function dot(a: readonly number[], b: readonly number[]): number {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i]! * b[i]!;
  return s;
}
