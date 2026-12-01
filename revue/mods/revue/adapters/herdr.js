// adapters/herdr.js: the only place that talks to Herdr. Implements the
// Gateway port core/session.js declares (snapshots, contents, the draft
// store, delivery), plus the launch-time reads (source tab, agent, settings)
// and the notifications the View draws with.
import {
  readTextFile, appHome, hc, notify, focused, agents, spaces, panes, run, shared, setShared, keys,
} from "herdr";
import { mergeSettings } from "../core/settings.js";
import { pickAgent } from "../core/source.js";
import { shortPath } from "../core/layout.js";
import { resolveRoot, currentBranch, loadDiff, untrackedFiles, trackedFiles, readFile } from "./git.js";

// The merged settings for `name` plus a list of problems to show the person.
export async function loadSettings(name, defaults) {
  const problems = [];
  let given = {};
  try {
    const raw = await readTextFile(`${appHome()}/mods/${name}/mod.json`);
    given = JSON.parse(raw ?? "{}").settings ?? {};
  } catch (e) {
    problems.push(`mod.json could not be read: ${e.message}`);
  }
  return { settings: mergeSettings(defaults, given, problems), problems };
}

// The unsent review lives in one shared key so any copy can hand it on.
// A draft is {source, state}; an agent that died since is caught by
// agentAlive before the draft is ever used.
const DRAFT_KEY = "revue.draft";

export function loadDraft() {
  return shared(DRAFT_KEY) ?? null;
}

export function saveDraft(draft) {
  setShared(DRAFT_KEY, draft);
}

export function clearDraft() {
  setShared(DRAFT_KEY, null);
}

export function notifyError(body) {
  notify({ title: "Revue", body, level: "error" });
}

// `title` names the kind of notice: settings problems and snapshot
// warnings are different things, and a wrong title misfiles the report.
export function notifyWarn(body, title = "Revue") {
  notify({ title, body });
}

// The last bound source, kept apart from the draft: closing a pass clears
// the notes but must not forget which tab the review belongs to, or the
// next open (born in its own tab, with no agent in focus) would strand.
const SOURCE_KEY = "revue.source";

export function loadSource() {
  return shared(SOURCE_KEY) ?? null;
}

export function saveSource(source) {
  setShared(SOURCE_KEY, source);
}

// Agents offered when no source can be resolved: the focused space's first,
// then the rest, each named by space and tab so the choice is legible.
export function agentChoices() {
  const f = focused();
  const all = agents();
  const here = all.filter((a) => a.space === f?.space);
  const rest = all.filter((a) => a.space !== f?.space);
  return [...here, ...rest].map((a) => ({
    address: a.address, tab: a.tab, space: a.space,
    label: `${a.space_name} · ${a.tab_name || a.tab_index}`,
  }));
}

// Build a source from a picked agent: the repository is the agent pane's
// live cwd (the space folder is only a fallback), same rule as resolveSource.
export async function sourceForChoice(choice) {
  const space = spaces().find((s) => s.id === choice.space);
  const agentCwd = panes().find((p) => p.tab === choice.tab && p.terminal)?.cwd;
  const root = await resolveRoot(agentCwd || space?.folder, space?.machine);
  if (!root) return { error: "Not a git repository" };
  return { source: { tab: choice.tab, space: choice.space, agent: choice.address, machine: space?.machine ?? null, root } };
}

// Name the review's pane "revue" (bright, like the agent's program name);
// the muted home-relative path reads in the mod's path bar directly below,
// since Herdr's header is a single bright string with no two-tone cwd.
export function renameOwnPane() {
  const space = spaces().find((s) => s.active);
  const tab = (space?.tabs ?? []).find((t) => t.active)?.id;
  const pane = panes().find((p) => p.mod === "revue" && p.tab === tab)?.pane;
  if (pane) run("pane.rename", { pane, name: "revue" });
}

// The key that flips the review's panes: Tab when the person installed the
// keys.json `mod:revue` section (delivered to nextCommand as the pane
// command), else the built-in ctrl-p. Read from the live keymap so the
// footer never teaches a key that isn't bound.
export function paneKey() {
  try {
    const bound = (keys() ?? []).some((k) => k.section === "mod:revue" && k.keys === "tab");
    return bound ? "Tab" : "ctrl-p";
  } catch {
    return "ctrl-p";
  }
}

// The tab the review binds to: its first agent and its repository, or an
// error message the view shows as a toast. focused() at init is the last
// focused TERMINAL, not the review, so the caller is read from the shown
// space (tab.new creates the copy in the selected space) and its active tab
// (the copy's own): deterministic, not a focus guess.
export async function resolveSource() {
  const space = spaces().find((s) => s.active) ?? spaces().find((s) => s.id === focused()?.space);
  const ownTab = (space?.tabs ?? []).find((t) => t.active)?.id;
  const inSpace = agents().filter((a) => a.space === space?.id && a.tab !== ownTab);
  const agent = pickAgent(inSpace, loadSource()?.tab);
  if (!agent) return { error: "No agent in this tab — review comments would have nowhere to go." };
  // The space's folder is where it was created, not where the agent works:
  // the repository is the agent pane's live cwd.
  const agentCwd = panes().find((p) => p.tab === agent.tab && p.terminal)?.cwd;
  const root = await resolveRoot(agentCwd || space?.folder, space?.machine);
  if (!root) return { error: "Not a git repository" };
  return { source: { tab: agent.tab, space: space.id, agent: agent.address, machine: space?.machine ?? null, root } };
}

export function createGateway() {
  return {
    // Everything the session needs for one snapshot of one filter.
    async snapshot(source, filter, untracked) {
      const { root, machine } = source;
      const branch = await currentBranch(root, machine);
      if (filter === "all") {
        return { branch, paths: await trackedFiles(root, machine), nameStatus: "", diff: "", untracked: [], unreadable: [] };
      }
      const { nameStatus, diff } = await loadDiff(root, machine, filter);
      const extra = [];
      const unreadable = [];
      if (filter === "unstaged" && untracked) {
        const paths = await untrackedFiles(root, machine);
        // The reads run in parallel; one unreadable file must not sink the
        // whole snapshot: it stays in the tree with a placeholder instead of
        // silent empty content. Results keep the paths order.
        const read = await Promise.all(paths.map(async (path) => {
          try {
            return [path, await readFile(root, path, machine)];
          } catch {
            return [path, null];
          }
        }));
        for (const [path, content] of read) {
          extra.push([path, content]);
          if (content === null) unreadable.push(path);
        }
      }
      return { branch, paths: [], nameStatus, diff, untracked: extra, unreadable };
    },

    content(source, path) {
      return readFile(source.root, path, source.machine);
    },

    agentAlive(source) {
      return agents().some((a) => a.address === source.agent);
    },

    async send(source, message) {
      const r = await hc(["send", source.agent, message]);
      if (r.code !== 0) throw new Error(r.stderr?.trim() || "hc send failed");
    },

    // The draft store: the session's delivery rules read and write it.
    loadDraft,
    saveDraft,
    clearDraft,
  };
}
