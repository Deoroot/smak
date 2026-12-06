// The forge viewer (Babylon): bundles viewer.js (with what it uses of Babylon and of the forge) into dist/viewer.js with
// esbuild. Babylon 9 has to be bundled: its modules do not load loose in the browser. serve.mjs calls it on start and
// before serving the page if any file changed; the tests and capture.mjs go through serve.mjs.
//   node viewer/bundle.mjs     → writes dist/viewer.js and says how much it weighs
import { build } from "esbuild";
import { readFileSync, readdirSync, statSync, existsSync, rmSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url)), FORGE = resolve(HERE, "..");
export const OUT = join(HERE, "dist", "viewer.js");
/** Minify (slower to bundle; to measure the real weight). */
export const MINIFY = process.env.MINIFY === "1";

/** The date of the newest source file (viewer/, the forge's .mjs/.js files it imports and the .mod models). */
function newest() {
  let t = 0;
  for (const dir of [HERE, FORGE, join(FORGE, "models")]) for (const f of readdirSync(dir)) if (/\.(m?js|mod)$/.test(f)) t = Math.max(t, statSync(join(dir, f)).mtimeMs);
  return t;
}
/** Does it have to be bundled again? */
export const stale = () => !existsSync(OUT) || statSync(OUT).mtimeMs < newest();

/** Bundles; returns { bytes, gzip, ms }. */
export async function bundle() {
  const t0 = Date.now();
  rmSync(dirname(OUT), { recursive: true, force: true }); // the chunks carry a hash: without this, the old ones pile up
  await build({
    entryPoints: [join(HERE, "viewer.js")], bundle: true, format: "esm", minify: MINIFY, sourcemap: true, target: "es2022",
    // the command line of checks.mjs loads Node and forge.mjs with a dynamic import(): in separate chunks (splitting), which
    // the browser never asks for
    outdir: dirname(OUT), splitting: true, logLevel: "warning", external: ["node:*"], loader: { ".mod": "text" }, nodePaths: [join(FORGE, "node_modules")],
  });
  const data = readFileSync(OUT);
  return { bytes: data.length, gzip: gzipSync(data).length, ms: Date.now() - t0 };
}
/** Bundles only if something changed. */
export async function upToDate() { return stale() ? bundle() : null; }

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const r = await bundle();
  console.log(`${OUT}: ${(r.bytes / 1e6).toFixed(2)} MB (${(r.gzip / 1e6).toFixed(2)} MB gzipped), ${r.ms} ms`);
}
