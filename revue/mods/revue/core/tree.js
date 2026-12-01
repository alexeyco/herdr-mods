// tree.js: the hierarchical file tree. Pure logic; node --test covers it.

// Build a directory tree from repo-relative paths. Nodes:
// { name, path, dir, children } — children only on dirs, sorted dirs first,
// then files, each alphabetically.
export function buildTree(paths) {
  const root = { name: "", path: "", dir: true, children: [] };
  const dirs = new Map([["", root]]);
  for (const path of [...paths].sort()) {
    const parts = path.split("/");
    let parent = root;
    let acc = "";
    for (let i = 0; i < parts.length - 1; i++) {
      acc = acc ? `${acc}/${parts[i]}` : parts[i];
      let node = dirs.get(acc);
      if (!node) {
        node = { name: parts[i], path: acc, dir: true, children: [] };
        dirs.set(acc, node);
        parent.children.push(node);
      }
      parent = node;
    }
    parent.children.push({ name: parts[parts.length - 1], path, dir: false });
  }
  const sort = (node) => {
    node.children.sort((a, b) => (a.dir === b.dir ? a.name.localeCompare(b.name) : a.dir ? -1 : 1));
    for (const c of node.children) if (c.dir) sort(c);
  };
  sort(root);
  return root;
}

// Visible rows [{ node, depth }] with collapsed dirs' children skipped.
// The root itself is not a row; its children start at depth 0.
export function flattenTree(root, collapsed) {
  const rows = [];
  const walk = (node, depth) => {
    for (const child of node.children) {
      rows.push({ node: child, depth });
      if (child.dir && !collapsed.has(child.path)) walk(child, depth + 1);
    }
  };
  walk(root, 0);
  return rows;
}
