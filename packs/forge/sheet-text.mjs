// Changes to the text of a forge sheet (packs/forge/sheets/*.json) without touching the rest: the viewer edits by hand
// (viewer/edit.js) and serve.mjs writes with this, so the sheet keeps its lines as they were written (one room per
// line, its comments in "note"...). It only changes the characters of the touched value (or adds the key or the item).
// It runs in Node and in the browser.
//   apply(text, ops) with ops = [{ op: "put", route: ["doors", 3, "at"], value: 0.3 },
//                                { op: "add", route: ["rooms", 7, "props"], value: { gen: "placed", ... } }]
// "put" changes the value of a key of an object (or adds it at the end of the object) or an item of a list;
// "add" puts an item at the end of a list. Whatever is not found throws an error.

/** Reads a JSON value and notes where each thing is: { type, begin, end, value, keys: Map(k -> {begin, end, node}), children }. */
export function parse(text) {
  let i = 0;
  const blank = () => { while (i < text.length && /\s/.test(text[i])) i += 1; };
  const error = (msg) => { const line = text.slice(0, i).split("\n").length; return new Error(`sheet: ${msg} (line ${line})`); };
  function value() {
    blank();
    const begin = i, c = text[i];
    if (c === "{") {
      i += 1; const keys = new Map(); blank();
      if (text[i] === "}") { i += 1; return { type: "object", begin, end: i, keys }; }
      for (;;) {
        blank(); const kStart = i, k = string(); blank();
        if (text[i] !== ":") throw error("missing ':'");
        i += 1; const n = value(); keys.set(k, { begin: kStart, end: n.end, node: n }); blank();
        if (text[i] === ",") { i += 1; continue; }
        if (text[i] === "}") { i += 1; return { type: "object", begin, end: i, keys }; }
        throw error("missing ',' or '}'");
      }
    }
    if (c === "[") {
      i += 1; const children = []; blank();
      if (text[i] === "]") { i += 1; return { type: "list", begin, end: i, children }; }
      for (;;) {
        children.push(value()); blank();
        if (text[i] === ",") { i += 1; continue; }
        if (text[i] === "]") { i += 1; return { type: "list", begin, end: i, children }; }
        throw error("missing ',' or ']'");
      }
    }
    if (c === "\"") { string(); return { type: "simple", begin, end: i }; }
    const m = /^(-?\d+(\.\d+)?([eE][+-]?\d+)?|true|false|null)/.exec(text.slice(i, i + 40));
    if (!m) throw error(`cannot understand '${text.slice(i, i + 12)}'`);
    i += m[0].length;
    return { type: "simple", begin, end: i };
  }
  function string() {
    if (text[i] !== "\"") throw error("a string was expected");
    const begin = i; i += 1;
    while (i < text.length && text[i] !== "\"") i += text[i] === "\\" ? 2 : 1;
    i += 1;
    return JSON.parse(text.slice(begin, i));
  }
  const root = value(); blank();
  if (i < text.length) throw error("text left at the end");
  return root;
}

/** A value on one line, in the sheets' style: { "a": 1, "b": [1, 2] }. Numbers with 3 decimals at most. */
export function format(v) {
  if (typeof v === "number") return String(Math.round(v * 1000) / 1000);
  if (Array.isArray(v)) return `[${v.map(format).join(", ")}]`;
  if (v && typeof v === "object") { const ks = Object.keys(v).filter((k) => v[k] !== undefined); return ks.length ? `{ ${ks.map((k) => `${JSON.stringify(k)}: ${format(v[k])}`).join(", ")} }` : "{}"; }
  return JSON.stringify(v);
}

function find(root, path) {
  let n = root;
  for (const k of path) {
    if (typeof k === "number") { if (n.type !== "list" || !n.children[k]) throw new Error(`sheet: ${path.join(".")} is not there (missing [${k}])`); n = n.children[k]; }
    else { if (n.type !== "object" || !n.keys.has(k)) throw new Error(`sheet: ${path.join(".")} is not there (missing '${k}')`); n = n.keys.get(k).node; }
  }
  return n;
}
const change = (text, begin, end, fresh) => text.slice(0, begin) + fresh + text.slice(end);

/** One change ("put" or "add") in the text; returns the new text. */
export function applyOne(text, { op, route, value }) {
  const root = parse(text), v = format(value);
  if (op === "put") {
    const parent = find(root, route.slice(0, -1)), k = route.at(-1);
    if (typeof k === "number") { const h = parent.children?.[k]; if (!h) throw new Error(`sheet: ${route.join(".")} is not there`); return change(text, h.begin, h.end, v); }
    if (parent.type !== "object") throw new Error(`sheet: ${route.slice(0, -1).join(".")} is not an object`);
    const has = parent.keys.get(k);
    if (has) return change(text, has.node.begin, has.node.end, v);
    // the new key, after the last one (or alone in the empty object), with the space before the closing as it was
    const last = [...parent.keys.values()].at(-1);
    if (!last) return change(text, parent.begin, parent.end, `{ ${JSON.stringify(k)}: ${v} }`);
    return change(text, last.end, last.end, `, ${JSON.stringify(k)}: ${v}`);
  }
  if (op === "add") {
    const list = find(root, route);
    if (list.type !== "list") throw new Error(`sheet: ${route.join(".")} is not a list`);
    const last = list.children.at(-1);
    if (!last) return change(text, list.begin, list.end, `[ ${v} ]`);
    // if the items go one per line, the new one does too (with the last one's indentation)
    const before = text.slice(0, last.begin), indent = /\n([ \t]*)$/.exec(before);
    return change(text, last.end, last.end, indent ? `,\n${indent[1]}${v}` : `, ${v}`);
  }
  throw new Error(`sheet: there is no change '${op}'`);
}

/** All the changes, in order. */
export const apply = (text, ops) => ops.reduce(applyOne, text);

/** The same changes on the already read sheet (an object), to forge what was edited without going through the text. */
export function applyToSheet(sheet, ops) {
  for (const { op, route, value } of ops) {
    let n = sheet;
    for (const k of route.slice(0, op === "add" ? route.length : -1)) { n = n?.[k]; if (n === undefined) throw new Error(`sheet: ${route.join(".")} is not there`); }
    if (op === "add") n.push(structuredClone(value)); else n[route.at(-1)] = structuredClone(value);
  }
  return sheet;
}
