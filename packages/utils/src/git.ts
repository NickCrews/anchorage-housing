/** Reading the git checkout. Runs `git`, so it needs Node. */

import { execFileSync } from 'node:child_process';

/** The commit `dir` is checked out at, or null outside a git checkout. */
export function gitCommit(dir: string): string | null {
  try {
    return execFileSync('git', ['rev-parse', 'HEAD'], { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return null;
  }
}
