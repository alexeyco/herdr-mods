// git.js: every git read behind one runner. Read-only flags keep the reads
// from refreshing the index or racing the agent's own git; quotePath=false
// keeps UTF-8 names raw instead of octal-quoted. `on` runs the command on the
// space's machine when it is remote.
import { exec, readTextFile } from "herdr";

const READ_ONLY = [
  "--no-optional-locks",
  "-c", "core.fsmonitor=false",
  "-c", "diff.autoRefreshIndex=false",
  "-c", "core.quotePath=false",
];

// Herdr caps exec output at 8 MiB and readTextFile at 1 MiB. A read at the
// cap is refused or truncated — either way it cannot be reviewed whole, so
// it fails loudly instead of silently showing half a diff or an empty file.
const EXEC_LIMIT = 8 * 1024 * 1024;

export function git(args, cwd, on) {
  return exec("git", [...READ_ONLY, ...args], { cwd, on });
}

// UTF-8 byte length: Herdr's exec cap is in bytes, but stdout.length counts
// UTF-16 units, so a multi-byte diff could slip under a character-count check
// after the host already truncated it. Count bytes to fail loudly instead.
function byteLength(s) {
  let n = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 0x80) n += 1;
    else if (c < 0x800) n += 2;
    else if (c >= 0xd800 && c <= 0xdbff) { n += 4; i++; }
    else n += 3;
  }
  return n;
}

function checked(r, what) {
  if (r.code !== 0) throw new Error(r.stderr?.trim() || `${what} failed`);
  if (byteLength(r.stdout) >= EXEC_LIMIT - 1024) {
    throw new Error(`${what} exceeds Herdr's 8 MiB output limit — narrow the filter, or commit or stash some changes`);
  }
  return r.stdout;
}

// The repository root for a folder, or null outside a repository. A git
// that cannot run (missing, an unreachable machine) is a different failure:
// name it instead of calling the folder "not a repository".
export async function resolveRoot(folder, on) {
  if (!folder) return null;
  let r;
  try {
    r = await git(["rev-parse", "--show-toplevel"], folder, on);
  } catch (e) {
    // ENOENT is the host's "no such executable": say it in plain words.
    const detail = /ENOENT/.test(e.message) ? "git is not installed or not on PATH" : e.message;
    throw new Error(`Git could not run: ${detail}`);
  }
  return r.code === 0 ? r.stdout.trim() : null;
}

export async function currentBranch(root, on) {
  const name = checked(await git(["branch", "--show-current"], root, on), "git branch").trim();
  if (name) return name;
  return checked(await git(["rev-parse", "--short", "HEAD"], root, on), "git rev-parse").trim() || "HEAD";
}

// The snapshot for a diff mode: name-status marks and the full-context diff.
export async function loadDiff(root, on, filter) {
  const cached = filter === "staged" ? ["--cached"] : [];
  const [marks, diff] = await Promise.all([
    git(["diff", "--name-status", "-M", "-z", ...cached], root, on),
    git(["diff", "--no-color", "--no-ext-diff", "--no-textconv", "--unified=1000000", "-M", ...cached], root, on),
  ]);
  return { nameStatus: checked(marks, "git diff --name-status"), diff: checked(diff, "The diff") };
}

export async function untrackedFiles(root, on) {
  return checked(await git(["ls-files", "--others", "--exclude-standard", "-z"], root, on), "git ls-files").split("\0").filter(Boolean);
}

export async function trackedFiles(root, on) {
  return checked(await git(["ls-files", "-z"], root, on), "git ls-files").split("\0").filter(Boolean);
}

export async function readFile(root, path, on) {
  const text = await readTextFile(`${root}/${path}`, { on });
  if (text === null) throw new Error(`Could not read ${path}: it is missing, or larger than Herdr's 1 MiB read limit`);
  return text;
}
