// Fails if the repo holds a CLAUDE.md, in any folder. Guidance for people and
// for agents lives in CONTRIBUTING.md, so there is one copy to keep right.
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";

const found = execFileSync(
  "git",
  // Untracked files count too, so it fails before the commit; ignored ones don't.
  ["ls-files", "-z", "--cached", "--others", "--exclude-standard", "--", ":(top,icase,glob)**/CLAUDE.md"],
  { encoding: "utf8" },
)
  .split("\0")
  // The index still lists a file that is deleted but not staged.
  .filter((path) => path && existsSync(path));

if (found.length > 0) {
  console.error(`Move this content to CONTRIBUTING.md and delete the file:\n  ${found.join("\n  ")}`);
  process.exit(1);
}
