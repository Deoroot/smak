// Opens the forge viewer: a minimal static server (only 127.0.0.1).
//   node serve.mjs [--port 8765] [--forge monastery [--seed N] [--out file]] [sheet]
// The viewer forges the place itself (?sheet=<sheet>&seed=N); with --forge the plan is also written to
// out/forge/<sheet>.plan.json (for whoever reads it outside the viewer). Routes:
//   /viewer/...            the files of packs/forge/viewer (viewer.html bundles the viewer again first if a file changed)
//   /sheets.json           the names of the sheets in the sheets folder
//   /sheets/<name>.json    a sheet
//   /sheet-files/<path>    another file of the sheets folder that a sheet names (sky profiles)
//   /styles/<name>.json    the viewer's styles (packs/forge/styles)
//   /bsp/...               with --bsp <place.bsp> [--game <folder> ...]: the compiled map, its textures and lightmaps,
//                          and the sheet held against it (viewer/bsp-scene.mjs); the viewer's "Map" selector draws it
//   POST /sheet/<name>     with { ops } (sheet-text.mjs): writes what was edited in the viewer (viewer/edit.js) into the
//                          sheet, only the touched values, if the sheet that is left reads and forges; if not, 400 and
//                          nothing is written.
import { createServer } from "node:http";
import { readFile, readdir, stat, writeFile } from "node:fs/promises";
import { dirname, join, resolve, sep, extname } from "node:path";
import { fileURLToPath } from "node:url";
import { forge, loadSheet, writePlan } from "./sheets.mjs";
import { apply } from "./sheet-text.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8", ".json": "application/json; charset=utf-8", ".css": "text/css; charset=utf-8", ".png": "image/png", ".svg": "image/svg+xml", ".map": "application/json; charset=utf-8" };

/** Writes the changes ops into <sheet>.json of the sheets folder; returns { ok, motif }. */
export async function writeSheet(sheets, sheet, ops) {
  if (!/^[a-z0-9_]+$/.test(sheet) || !Array.isArray(ops) || !ops.length) return { ok: false, motif: "bad sheet or ops" };
  const f = join(sheets, `${sheet}.json`);
  let text;
  try {
    text = apply(await readFile(f, "utf8"), ops);
    forge(JSON.parse(text), 1); // it must read and forge (the viewer shows the checks)
  } catch (e) { return { ok: false, motif: String(e.message ?? e) }; }
  await writeFile(f, text.replace(/\r\n/g, "\n"), "utf8");
  return { ok: true, changes: ops.length };
}

/** Starts the server and returns the promise of the `http.Server` already listening (port 0 = a free one). sheets: the
 *  folder of the sheets, where POST /sheet writes (the tests give a copy). */
export function serve({ port = 8765, sheets = join(HERE, "sheets"), bsp = null } = {}) {
  let bspRoute = null;
  const sheetsDir = resolve(sheets), stylesDir = join(HERE, "styles"), viewerDir = join(HERE, "viewer");
  const inside = (dir, f) => f === dir || f.startsWith(dir + sep);
  const srv = createServer(async (req, res) => {
    try {
      const route = decodeURIComponent(new URL(req.url, "http://localhost").pathname);
      if (route.split(/[\/\\]/).includes("..") || route.includes("\0")) { res.writeHead(403).end("forbidden"); return; }
      if (req.method === "POST" && route.startsWith("/sheet/")) {
        let body = "";
        for await (const t of req) { body += t; if (body.length > 1e6) throw new Error("too much"); }
        const r = await writeSheet(sheetsDir, route.slice(7), JSON.parse(body).ops);
        if (r.ok) console.log(`sheet ${route.slice(7)}: ${r.changes} changes written`);
        res.writeHead(r.ok ? 200 : 400, { "Content-Type": TYPES[".json"] }).end(JSON.stringify(r));
        return;
      }
      if (bsp && route.startsWith("/bsp/")) {
        bspRoute ??= (await import("./viewer/bsp-scene.mjs")).bspRoutes(bsp);
        if (bspRoute(route, res)) return;
      }
      if (route === "/viewer/viewer.html") {
        const { upToDate } = await import("./viewer/bundle.mjs");
        const r = await upToDate();
        if (r) console.log(`Babylon viewer bundled: ${(r.bytes / 1e6).toFixed(1)} MB in ${r.ms} ms`);
      }
      if (route === "/sheets.json") {
        const names = (await readdir(sheetsDir)).filter((f) => f.endsWith(".json")).map((f) => f.slice(0, -5)).sort();
        res.writeHead(200, { "Content-Type": TYPES[".json"], "Cache-Control": "no-store" }).end(JSON.stringify(names));
        return;
      }
      let f;
      if (route.startsWith("/viewer/")) f = resolve(join(viewerDir, route.slice(8)));
      else if (/^\/sheets\/[^/]+\.json$/.test(route)) f = resolve(join(sheetsDir, route.slice(8)));
      else if (route.startsWith("/sheet-files/")) f = resolve(join(sheetsDir, route.slice(13)));
      else if (/^\/styles\/[^/]+\.json$/.test(route)) f = resolve(join(stylesDir, route.slice(8)));
      else { res.writeHead(404).end("not found"); return; }
      const root = route.startsWith("/viewer/") ? viewerDir : route.startsWith("/styles/") ? stylesDir : sheetsDir;
      if (!inside(root, f)) { res.writeHead(403).end("forbidden"); return; }
      if (!(await stat(f)).isFile()) throw new Error("not a file");
      res.writeHead(200, { "Content-Type": TYPES[extname(f).toLowerCase()] ?? "application/octet-stream", "Cache-Control": "no-store" });
      res.end(await readFile(f));
    } catch { res.writeHead(404).end("not found"); }
  });
  return new Promise((ok, bad) => { srv.once("error", bad); srv.listen(port, "127.0.0.1", () => ok(srv)); });
}

/** The viewer that the captures and the tests open. */
export const viewerUrl = (port, sheet, seed = 1) => `http://localhost:${port}/viewer/viewer.html?sheet=${sheet}&seed=${seed}`;

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const argv = process.argv.slice(2);
  const option = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv.splice(i, 2)[1] : d; };
  const port = Number(option("--port", 8765));
  const forgeName = option("--forge", null);
  const seed = Number(option("--seed", 1));
  const out = option("--out", null), bspFile = option("--bsp", null), games = [];
  for (let i = argv.indexOf("--game"); i >= 0; i = argv.indexOf("--game")) games.push(argv.splice(i, 2)[1]);
  const sheet = forgeName ?? argv.find((a) => !a.startsWith("--")) ?? "monastery";
  if (forgeName) {
    const path = out ?? join(process.cwd(), "out", "forge", `${sheet}.plan.json`);
    writePlan(forge(loadSheet(sheet), seed), path);
    console.log(`forged ${sheet} (seed ${seed}) -> ${path}`);
  }
  const srv = await serve({ port, ...(bspFile ? { bsp: { file: resolve(bspFile), games, sheet, seed } } : {}) });
  console.log(`Viewer: ${viewerUrl(srv.address().port, sheet, seed)}${bspFile ? "&map=compiled" : ""}\n(Ctrl+C to close)`);
}
