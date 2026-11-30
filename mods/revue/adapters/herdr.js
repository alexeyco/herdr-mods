// adapters/herdr.js: the only place that talks to Herdr. Implements the
// gateway the core session expects, plus the launch-time reads (source tab,
// agent, settings) and the delivery/close side effects.
import {
  readTextFile, appHome, exec, hc, notify, closeOverlay, focused, agents, spaces,
} from "herdr";
import { mergeSettings } from "../core/settings.js";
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

// The tab the review binds to: its first agent and its repository, or an
// error message the view shows as a toast.
export async function resolveSource() {
  const f = focused();
  const space = spaces().find((s) => s.id === f?.space);
  const agent = agents().find((a) => a.tab === f?.tab);
  if (!agent) return { error: "No agent in this tab — review comments would have nowhere to go." };
  const root = await resolveRoot(f?.cwd || space?.folder, space?.machine);
  if (!root) return { error: "Not a git repository" };
  return { source: { tab: f.tab, space: space?.id ?? null, agent: agent.address, machine: space?.machine ?? null, root } };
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
        for (const path of await untrackedFiles(root, machine)) {
          // One unreadable file must not sink the whole snapshot: it stays
          // in the tree with a placeholder instead of silent empty content.
          try {
            extra.push([path, await readFile(root, path, machine)]);
          } catch {
            extra.push([path, null]);
            unreadable.push(path);
          }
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

    error(body) {
      notify({ title: "Revue", body, level: "error" });
    },

    // `title` names the kind of notice: settings problems and snapshot
    // warnings are different things, and a wrong title misfiles the report.
    warn(body, title = "Revue") {
      notify({ title, body });
    },

    close(overlay) {
      closeOverlay(overlay);
    },
  };
}
