// adapters/file-icons.js: keeps the view's Better Icons table current. Reads
// the table once, then again whenever Better Icons' folder changes; while
// the folder is absent, polls gently so installing it needs no restart.
import { appHome, readTextFile, watchFolder } from "herdr";
import { PACK } from "../core/file-icons.js";

const POLL_MS = 10000;
let table = null;

async function readTable() {
  try {
    const text = await readTextFile(`${appHome()}/${PACK}/icons.json`);
    const read = text ? JSON.parse(text) : null;
    return read?.file && read?.folder && read?.fileNames && read?.folderNames && read?.fileExtensions ? read : null;
  } catch {
    return null;
  }
}

export async function loadFileIcons(reread = false) {
  if (!table || reread) table = await readTable();
  return table;
}

// A reread gives a new object, so the view can tell by identity alone
// whether it needs to redraw.
export function followFileIcons(view, cx) {
  view.fileIcons ??= null;
  const show = async (cx, reread) => {
    const next = await loadFileIcons(reread);
    if (next === view.fileIcons) return;
    view.fileIcons = next;
    cx.notify();
  };
  cx.spawn(async (cx) => {
    await show(cx, false);
    for (;;) {
      try {
        await watchFolder(`${appHome()}/${PACK}`);
      } catch {
        await new Promise((done) => cx.timer.after(POLL_MS, done));
      }
      await show(cx, true);
    }
  });
}
