// git.js: every git read behind one runner. Read-only flags keep the reads
// from refreshing the index or racing the agent's own git. `on` runs the
// command on the space's machine when it is remote.
import { exec, readTextFile } from "herdr";

const READ_ONLY = ["--no-optional-locks", "-c", "core.fsmonitor=false", "-c", "diff.autoRefreshIndex=false"];

export function git(args, cwd, on) {
  return exec("git", [...READ_ONLY, ...args], { cwd, on });
}

// The repository root for a folder, or null outside a repository.
export async function resolveRoot(folder, on) {
  if (!folder) return null;
  try {
    const r = await git(["rev-parse", "--show-toplevel"], folder, on);
    return r.code === 0 ? r.stdout.trim() : null;
  } catch {
    return null;
  }
}

export async function currentBranch(root, on) {
  const r = await git(["branch", "--show-current"], root, on);
  const name = r.stdout.trim();
  if (name) return name;
  const h = await git(["rev-parse", "--short", "HEAD"], root, on);
  return h.stdout.trim() || "HEAD";
}

// The snapshot for a diff mode: name-status marks and the full-context diff.
export async function loadDiff(root, on, filter) {
  const cached = filter === "staged" ? ["--cached"] : [];
  const [marks, diff] = await Promise.all([
    git(["diff", "--name-status", "-M", "-z", ...cached], root, on),
    git(["diff", "--no-color", "--no-ext-diff", "--no-textconv", "--unified=1000000", "-M", ...cached], root, on),
  ]);
  return { nameStatus: marks.stdout, diff: diff.stdout };
}

export async function untrackedFiles(root, on) {
  const r = await git(["ls-files", "--others", "--exclude-standard", "-z"], root, on);
  return r.stdout.split("\0").filter(Boolean);
}

export async function trackedFiles(root, on) {
  const r = await git(["ls-files", "-z"], root, on);
  return r.stdout.split("\0").filter(Boolean);
}

export async function readFile(root, path, on) {
  return (await readTextFile(`${root}/${path}`, { on })) ?? "";
}
