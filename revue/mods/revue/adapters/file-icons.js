// adapters/file-icons.js: keeps the view's icon-pack table current. Reads
// the table once, then again whenever the pack's folder changes; while
// the folder is absent, polls gently so installing it needs no restart.
// The cache belongs to this follower, not the module: each copy of the mod
// keeps its own, and the table reaches the view through a callback the
// view owns — the adapter never writes view fields.
import { appHome, readTextFile, watchFolder } from "herdr";
import { PACK } from "../core/file-icons.js";

const POLL_MS = 10000;

async function readTable() {
  try {
    const text = await readTextFile(`${appHome()}/${PACK}/icons.json`);
    const read = text ? JSON.parse(text) : null;
    return read?.file && read?.folder && read?.fileNames && read?.folderNames && read?.fileExtensions ? read : null;
  } catch {
    return null;
  }
}

// A reread gives a new object, so the view can tell by identity alone
// whether it needs to redraw.
export function followFileIcons(cx, onChange) {
  let table = null;
  let delivered = null;
  const show = async (cx, reread) => {
    if (!table || reread) table = await readTable();
    if (table === delivered) return;
    delivered = table;
    onChange(table);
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
