// The forge viewer with Babylon. It forges the place in the browser (?sheet=monastery&seed=3, with ../forge.mjs), checks it
// (../checks.mjs), draws it as a mock-up and shows which rule each thing comes from. It also opens an already written
// plan (?plan=/<folder>/<sheet>.plan.json).
// The parts: scene.js (and figures, annotations, surroundings, trees, masonry), textures.js, style.js, light.js,
// walk.js, camera.js, inspector.js, framings.js (the sheet's named views), edit.js (drag and write into the sheet), bsp.js
// (the compiled map in the same scene, with serve.mjs --bsp: ?map=compiled|both|differences);
// the panel is panel.js. ?textures=painted opens already painted, ?light=1 with the light on, ?style=psx&sky=bile with
// a style. It is bundled with bundle.mjs (esbuild).
// It exposes window.viewer for the captures and the tests.
import { B, lin, md, meshesOf, fromHsl, setBackground } from "./engine.js";
import { useScene, U_MASONRY } from "./material.js";
import { build, LAYERS, ANNOTATION_LAYERS } from "./scene.js";
import { createLabels, fitLines } from "./annotations.js";
import { useScene as useSceneTex, applyTextures, useMaterials, TEXTURE_MODES, worldUv } from "./textures.js";
import { createCamera } from "./camera.js";
import { createWalk } from "./walk.js";
import { createLight, EXPOSURE } from "./light.js";
import { createStyle, STYLES } from "./style.js";
import { createMarks } from "./marks.js";
import { inspect, prefix, lineOf } from "./inspector.js";
import { createFramings } from "./framings.js";
import { testApi } from "./test-api.js";
import { createEdit } from "./edit.js";
import { createPanel } from "./panel.js";
import { lightAt, ROUTE_HEIGHT } from "../lights.mjs";
import { forge } from "../forge.mjs";
import { check, lineOfSight } from "../checks.mjs";
import { forgeGood, retryText } from "../retry.mjs";
import { createVersionSelector, versionPlan, hasVersion, checkAll } from "./versions.js";
import { createBsp, MAP_MODES } from "./bsp.js";
import { GOLDSRC } from "../goldsrc.mjs";

/** Drawing group of the culprit in red (seen through what covers it) and of the highlight boxes. */
const X_RAY = 1, MARKS_GROUP = 3;
/** Zoom of the orthographic view when going to a fault's mark (plan, iso); in 3D, from where it is looked at (m: back, up). */
const FAULT_ZOOM = 4, FAULT_LOOK = [6, 5];
/** Background without a sky (sRGB). */
const NO_SKY_BACKGROUND = "#50555c";

const $ = (id) => document.getElementById(id);
const container = $("view");
addEventListener("error", (e) => { window.VIEWER_ERROR = String(e.message); });
addEventListener("unhandledrejection", (e) => { window.VIEWER_ERROR = String(e.reason?.message ?? e.reason); });
function showError(msg) {
  const e = $("error");
  e.style.display = "block"; e.innerHTML = "";
  const b = document.createElement("b"); b.textContent = "Could not load the place. ";
  e.append(b, document.createTextNode(msg));
  $("state").textContent = "Error";
}

// ── where the plan comes from ──
const params = new URLSearchParams(location.search);
const planUrl = params.get("plan");
let currentSheet = params.get("sheet"), currentSeed = Number(params.get("seed") ?? 1) || 1;
const sheets = new Map();
async function readSheet(name) {
  if (!sheets.has(name)) {
    const r = await fetch(`/sheets/${name}.json`);
    if (!r.ok) throw new Error(`sheets/${name}.json: HTTP ${r.status}`);
    sheets.set(name, await r.json());
  }
  return structuredClone(sheets.get(name));
}
let places = [];
try { const r = await fetch("/sheets.json"); if (r.ok) places = await r.json(); } catch { /* no list */ }

// ── engine, scene, the mock-up's light, camera ──
const canvas = document.createElement("canvas");
canvas.id = "canvas"; canvas.style.width = "100%"; canvas.style.height = "100%"; // later, style.js (scale: whole pixels)
canvas.style.touchAction = "none";
container.appendChild(canvas);
const engine = new B.Engine(canvas, false, { preserveDrawingBuffer: true, stencil: true, antialias: false, adaptToDeviceRatio: false });
const scene = new B.Scene(engine);
scene.useRightHandedSystem = true;
scene.imageProcessingConfiguration.isEnabled = false; // everything in linear; the final pass sets the sRGB
scene.skipPointerMovePicking = true;
scene.requireLightSorting = true;
scene.ambientColor = new B.Color3(0, 0, 0);
setBackground(scene, NO_SKY_BACKGROUND);
useScene(scene); useSceneTex(scene);
const skyLight = new B.HemisphericLight("sky", new B.Vector3(0, 1, 0), scene);
skyLight.diffuse = new B.Color3(1, 1, 1); skyLight.groundColor = lin(0x666a70); skyLight.specular = new B.Color3(0, 0, 0);
const sun = new B.DirectionalLight("sun", new B.Vector3(0, -1, 0), scene);
sun.specular = new B.Color3(0, 0, 0);
const labels = createLabels(container);
const camera = createCamera(scene, canvas, () => request());
const faultMarks = createMarks(scene);
const cam = camera.cam;
scene.activeCamera = cam;

let currentView = "", dirty = true;
const modeFromUrl = params.get("textures");
const state = { annot: true, roofs: true, storey: "all", textures: TEXTURE_MODES.includes(modeFromUrl) ? modeFromUrl : "flat", light: params.get("light") === "1", retry: params.get("retry") === "1", version: params.get("version"), visit: params.get("visit") === null ? null : Number(params.get("visit")), sel: null, red: false, hour: 15, layers: Object.fromEntries(LAYERS.map(([k]) => [k, true])),
  style: STYLES.includes(params.get("style")) ? params.get("style") : "plain", sky: params.get("sky"), map: MAP_MODES.includes(params.get("map")) ? params.get("map") : "sheet" };
let plan = null, world = null, reg = null, roofs = [], annot = null, results = [], forgeMs = 0;
let box = [[0, 0, 0], [1, 1, 1]], centre = [0, 0, 0];
const lightMode = createLight({ scene: scene, base: [skyLight, sun] });
const styleMode = createStyle({ scene: scene, camera: cam, base: [skyLight, sun] });
const sees = (a, b) => lineOfSight(plan, a, b).ve;
const bspView = createBsp(scene);

/** The sun by the hour (Babylon does not divide by pi: three's intensities / pi). */
function setHour(h) {
  state.hour = h;
  const a = ((h - 6) / 12) * Math.PI, height = Math.sin(a), R = 95;
  sun.direction = new B.Vector3(-R * Math.cos(a), -Math.max(-20, R * height), -R * 0.4).normalize();
  sun.intensity = (1.9 * Math.max(0.05, height)) / Math.PI;
  skyLight.intensity = (0.45 + 1.05 * Math.max(0, height)) / Math.PI;
  sun.diffuse = fromHsl(0.09, height < 0.35 ? 0.8 : 0.1, 0.5 + 0.5 * Math.min(1, height * 2));
  request();
}

// ── mounting a plan ──
async function mount({ sheet = currentSheet, seed = currentSeed, madePlan = null } = {}) {
  if (walk.active) leaveWalk();
  panel?.busy(true);
  try {
    const t0 = performance.now();
    const sheetData = madePlan ? null : edit.sheet(sheet) ?? await readSheet(sheet);
    if (sheetData && state.version && !hasVersion(sheetData, state.version)) { state.version = null; state.visit = null; }
    versionSelector?.set(sheetData ?? { versions: [] }, state.version, state.visit);
    if (sheetData && state.version) {
      // while editing, the seeds that came out at the start (no retry): a drag does not jump to another seed
      const key = `${sheet}|${seed}|${state.version}|${state.visit}`, fixed = edit.active && state.pinned?.key === key ? state.pinned : null;
      ({ plan, results: results } = versionPlan(sheetData, state.version, seed, state.visit, fixed));
      if (edit.active && !fixed) state.pinned = { key: key, base: plan.seed, visit: plan.visit, retry: plan.retry };
    }
    else if (sheetData && state.retry) ({ plan, results: results } = forgeGood(sheetData, seed));
    else { plan = madePlan ?? forge(sheetData, seed); results = check(plan); }
    forgeMs = performance.now() - t0;
  } catch (e) { showError(String(e.message ?? e)); panel?.busy(false); throw e; }
  const newSheet = plan.place !== currentSheet;
  currentSheet = plan.place; // the requested seed (with retry or a version, the plan's may be another)
  currentSeed = madePlan ? plan.retry?.requested ?? plan.seed : state.version ? seed : plan.retry?.requested ?? plan.seed;
  if (lightMode.active) lightMode.set(false, plan, world, sees, box);
  if (world) { removeBoxes(); world.dispose(false, false); annot.group.dispose(false, false); }
  const selBefore = state.sel ? `${state.sel.type}:${state.sel.id}` : null;
  let storeys;
  ({ world: world, reg, ceilings: roofs, annot, levels: storeys } = build(plan, scene));
  setStoreys(storeys);
  framings.set(madePlan ? null : edit.sheet(plan.place) ?? sheets.get(plan.place), storeys.map((n) => n.key));
  labels.set(annot.labels);
  faultMarks.set(results);
  setBackground(scene, plan.surroundings?.sky ?? NO_SKY_BACKGROUND);
  useMaterials(plan.materials); applyTextures(world, state.textures);
  const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
  for (const s of plan.rooms) {
    for (const [x, y, z] of [[s.box[0], Math.min(0, s.y0), s.box[1]], [s.box[2], s.y0 + s.height, s.box[3]]]) { mn[0] = Math.min(mn[0], x); mn[1] = Math.min(mn[1], y); mn[2] = Math.min(mn[2], z); mx[0] = Math.max(mx[0], x); mx[1] = Math.max(mx[1], y); mx[2] = Math.max(mx[2], z); }
  }
  box = [mn, mx]; centre = [0, 1, 2].map((k) => (mn[k] + mx[k]) / 2);
  lightMode.set(state.light, plan, world, sees, box);
  await setStyle(state.style, state.sky, false);
  state.sel = selBefore ? reg.map.get(selBefore) ?? null : null; state.red = false; edit.select(state.sel);
  resize();
  if (newSheet || !currentView) view(currentView || "floorplan");
  applyFilters();
  inspect(state, highlight());
  panel?.seed(currentSeed); panel?.activePlace(plan.place); panel?.checks(results); panel?.busy(false);
  if (!planUrl || madePlan === null) history.replaceState(null, "", `?sheet=${plan.place}&seed=${currentSeed}${state.textures !== "flat" ? `&textures=${state.textures}` : ""}${state.light ? "&light=1" : ""}${state.retry ? "&retry=1" : ""}${state.version ? `&version=${state.version}${state.visit !== null ? `&visit=${state.visit}` : ""}` : ""}${styleUrlText()}`);
  showStatus();
  draw();
}

function roomAt(x, y, z) {
  let best = null;
  for (const s of plan.rooms) {
    const [x0, z0, x1, z1] = s.box;
    if (x >= x0 && x <= x1 && z >= z0 && z <= z1 && y >= s.y0 - 0.6 && y <= s.y0 + s.height && (!best || s.y0 > best.y0)) best = s;
  }
  return best;
}
function showStatus() {
  if (walk?.active) {
    const e = walk.state(), s = roomAt(e.x, e.y, e.z);
    const light = lightMode.active ? lightAt(plan, [e.x, e.y + ROUTE_HEIGHT, e.z], s?.id, sees) : null;
    $("state").textContent = `Walking ${e.body.name === "forge" ? "" : `as the ${e.body.name} player `}${state.map === "compiled" ? "the compiled map " : ""}| ${s ? `${s.name} (${s.id})` : "outside the rooms"} | x ${e.x.toFixed(1)}, y ${e.y.toFixed(2)}, z ${e.z.toFixed(1)}, facing ${e.heading.toFixed(0)}º${light !== null ? ` | light ${light.toFixed(2)}${light < (plan.light?.threshold ?? 0.15) ? " (dark)" : ""}` : ""} | Esc to leave`;
    return;
  }
  const m = plan.measures ?? {}, good = results.filter((r) => r.ok).length;
  const versionText = plan.version ? `version ${plan.version}${state.visit !== null ? `, visit ${state.visit + 1}` : ""} | ` : "";
  $("state").textContent = `${plan.name} | ${versionText}${plan.retry ? retryText(plan.retry) : `seed ${plan.seed}`} | ${m.rooms} rooms, ${m.indoor_floor_m2} m² indoors (${m.total_floor_m2} in all), path ${m.path_m} m | ${m.enemies} enemies, ${m.figures ?? 0} figures, ${m.loot} loot, ${m.props} props, ${m.pieces} pieces | checks ${good}/${results.length}${good < results.length ? " ✘" : " ✔"} | textures ${state.textures}${lightText()} | style ${styleMode.name}${styleMode.active ? `, sky ${state.sky}` : ""}${bspView.available ? ` | map ${state.map}${bspView.info().compare ? `: ${bspView.info().compare.faults.length} differences` : ""}` : ""} | forged and checked in ${forgeMs.toFixed(0)} ms | Babylon`;
}
function lightText() {
  if (!lightMode.active) return ` | ${plan.lights?.length ?? 0} lights`;
  lightMode.near(lightPoint());
  const i = lightMode.info();
  return ` | light: ${i.lit} of ${i.total} on (the nearest), dark route ${i.percent.toFixed(0)} %`;
}
const lightPoint = () => (walk?.active ? cam.position : camera.st.target ?? new B.Vector3(...centre));
const sizeOf = () => [Math.max(100, container.clientWidth), Math.max(100, container.clientHeight)];

function resize() {
  engine.resize();
  if (camera.ortho && plan && currentView !== "3d" && !walk?.active) { const [w, h] = sizeOf(); camera.frame(box, w, h); }
  request();
}

/** Changes the view: 'floorplan' (orthographic from above, north up), 'iso' (orthographic at 30º from the SW) or '3d'. */
function view(v) {
  if (walk?.active) leaveWalk(false);
  currentView = v;
  document.querySelectorAll("[data-view]").forEach((b) => b.classList.toggle("on", b.dataset.view === v));
  const [cx, cy, cz] = centre, [w, h] = sizeOf();
  if (v === "3d") {
    const d = Math.max(box[1][0] - box[0][0], box[1][2] - box[0][2]) * 0.95;
    camera.set({ ortho: false, pos: [cx - d * 0.5, d * 0.62, cz + d * 0.78], target: [cx, 2, cz], rotate: true });
  } else if (v === "floorplan") {
    camera.set({ ortho: true, pos: [cx, 300, cz], target: centre, upper: [0, 0, -1], rotate: false });
    camera.frame(box, w, h);
  } else {
    const e = Math.PI / 6, hz = Math.cos(e) * Math.SQRT1_2;
    camera.set({ ortho: true, pos: [cx - 300 * hz, cy + 300 * Math.sin(e), cz + 300 * hz], target: centre, rotate: true });
    camera.frame(box, w, h);
  }
  if (reg) applyFilters();
  request();
}
function camera3d(from, to) {
  if (currentView !== "3d") view("3d");
  camera.set({ ortho: false, pos: from, target: to, rotate: true });
  request();
}
/** Sets a framing of the sheet (framings.js): its view, storey, roofs and annotations, and the camera. */
function setFraming(e) {
  if (walk.active) leaveWalk(false);
  Object.assign(state, { storey: e.storey ?? "all", roofs: e.roofs ?? true, annot: e.annotations ?? state.annot });
  view(e.view ?? "3d");
  if (currentView === "3d") camera3d(e.from, e.toward); else centreOrtho(e.toward, e.zoom);
  applyFilters();
}
const framings = createFramings({ go: setFraming, current: () => ({ view: currentView, from: camera.st.pos.asArray(), toward: camera.st.target.asArray(), zoom: camera.st.zoom, storey: state.storey, roofs: state.roofs, annotations: state.annot }) });

// ── filters: storey, layers, roofs, annotations ──
const storeyVisible = (p) => state.storey === "all" || p === "both" || p === state.storey;
/** The "Storey" selector: all and the plan's storeys (scene.js, storeysOf: basements, ground, upper, upper 2...). */
function setStoreys(storeys) {
  const sel = $("storey");
  sel.innerHTML = "";
  sel.append(new Option("all", "all"), ...storeys.map((n) => new Option(n.name, n.key)));
  if (!storeys.some((n) => n.key === state.storey)) state.storey = "all";
  sel.value = state.storey;
}
const layerVisible = (c) => state.layers[c] !== false && (!ANNOTATION_LAYERS.has(c) || state.annot);
function applyFilters() {
  for (const e of reg.list) e.group.setEnabled(storeyVisible(e.storey) && layerVisible(e.layer));
  // roofs, only seen from outside: not in plan view nor with a single storey (it is looked at inside)
  const withRoofs = state.roofs && currentView !== "floorplan" && state.storey === "all";
  for (const t of roofs) t.setEnabled(withRoofs);
  for (const it of annot.items) it.obj.visible = storeyVisible(it.storey) && layerVisible(it.layer);
  for (const m of boxes) m.setEnabled(md(m).entity.group.isEnabled(false));
  faultMarks.visible(layerVisible("faults"));
  $("b-roofs").classList.toggle("on", state.roofs);
  $("b-annot").classList.toggle("on", state.annot);
  $("storey").value = state.storey;
  panel?.layers(state.layers);
  U_MASONRY.grime = layerVisible("detail") ? 1 : 0;
  // the compiled map (bsp.js): the sheet's model hidden when the compiled one is shown alone
  state.map = bspView.set(state.map, { textures: state.textures, roofs: withRoofs, walking: !!walk?.active });
  world.setEnabled(state.map !== "compiled");
  $("mapsource").value = state.map;
  lightMode.refreshShadows(); styleMode.refreshShadows();
  request();
}

// ── rule: what did what ──
const sameRule = (r, p) => r === p || r.startsWith(`${p} `) || r.startsWith(`${p}.`) || r.startsWith(`${p}[`);
let boxes = [];
function removeBoxes() {
  for (const m of boxes) m.dispose();
  boxes = [];
}
function highlight() {
  for (const e of reg.list) for (const o of meshesOf(e.group)) {
    o.renderOverlay = false;
    if (md(o).xRays) { o.renderingGroupId = md(o).groupBefore ?? 0; md(o).xRays = false; }
  }
  removeBoxes();
  const sel = state.sel;
  if (!sel) return [];
  const p = prefix(sel.rule);
  const same = state.red ? [] : reg.list.filter((e) => e !== sel && sameRule(e.rule, p));
  const paint = (e, hex, edgeHex, widen) => {
    const c = lin(hex);
    for (const o of meshesOf(e.group)) { o.renderOverlay = true; o.overlayColor = c; o.overlayAlpha = 0.55; }
    const { min, max } = e.group.getHierarchyBoundingVectors(true, (m) => m.isVisible || md(m).propBox);
    if (!Number.isFinite(min.x)) return;
    const a = min.subtract(new B.Vector3(widen, widen, widen)), b = max.add(new B.Vector3(widen, widen, widen));
    const v = (i) => new B.Vector3(i & 1 ? b.x : a.x, i & 2 ? b.y : a.y, i & 4 ? b.z : a.z);
    const lines = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]].map(([i, j]) => [v(i), v(j)]);
    const h = B.MeshBuilder.CreateLineSystem("mark", { lines }, scene);
    h.color = lin(edgeHex); h.renderingGroupId = MARKS_GROUP; h.isPickable = false; md(h).entity = e;
    h.setEnabled(e.group.isEnabled(false));
    boxes.push(h);
  };
  same.forEach((e) => paint(e, 0x7a6200, 0xffe000, 0.1));
  if (state.red) {
    paint(sel, 0x9a0000, 0xff2020, 0.25);
    for (const o of meshesOf(sel.group)) { md(o).groupBefore = o.renderingGroupId; o.renderingGroupId = X_RAY; md(o).xRays = true; }
  } else paint(sel, 0x007a7a, 0x00ffff, 0.15);
  return same;
}
function select(type, id, { red = false, text = "", point = null } = {}) {
  state.sel = type ? reg.map.get(`${type}:${id}`) ?? null : null; state.point = state.sel ? point : null;
  state.red = red && !!state.sel; state.faultText = text;
  inspect(state, highlight()); edit.select(state.sel);
  request();
  return !!state.sel;
}
/** Centres the orthographic view (plan, iso) on a point [x, y, z] with a zoom. */
function centreOrtho(p, zoom) {
  const st = camera.st, d = new B.Vector3(...p).subtract(st.target), w = (st.base[1] - st.base[0]) / 2, h = (st.base[2] - st.base[3]) / 2;
  st.pos.addInPlace(d); st.target.addInPlace(d); st.base = [-w, w, h, -h]; st.zoom = zoom;
  camera.apply();
}
/** Takes the camera to a point: in plan and iso it centres on it (with FAULT_ZOOM); in 3D it looks at it from FAULT_LOOK. */
function goTo({ x, y, z }) {
  if (camera.ortho && !walk?.active) centreOrtho([x, y, z], Math.max(camera.st.zoom, FAULT_ZOOM));
  else if (!walk?.active) {
    const [back, up] = FAULT_LOOK;
    camera.set({ ortho: false, pos: [x - back * 0.7, y + up, z + back * 0.7], target: [x, y + 1, z], rotate: true });
  }
  request();
}
/** Clicking a fault: points at it in red (its rule) and, if it has marks, puts them in yellow and takes the camera to the first. */
function culprit(text) {
  const place = faultMarks.choose(text);
  if (place) goTo(place);
  return pointAt(text) || !!place;
}
function pointAt(text) {
  const fig = text.match(/\b(enemies|figures)\[(\d+)\]/);
  if (fig) return select(fig[1] === "enemies" ? "enemy" : "figure", Number(fig[2]), { red: true, text: text });
  const rule = text.match(/(rooms\.\w+(?:\.(?:shapes|props|lights)\[\d+\])?|doors\[\d+\]|surroundings\.\w+)/);
  if (rule) {
    const e = reg.list.find((x) => prefix(x.rule) === rule[1]) ?? reg.list.find((x) => sameRule(x.rule, rule[1]));
    if (e) return select(e.type, e.id, { red: true, text: text });
  }
  let last = null, where = -1;
  for (const s of plan.rooms) { const i = text.lastIndexOf(s.id); if (i > where && /\W|^$/.test(text[i + s.id.length] ?? "")) { where = i; last = s.id; } }
  return last ? select("room", last, { red: true, text: text }) : select(null);
}

// ── clicking: a ray against what is visible ──
const entityOf = (o) => { for (let x = o; x; x = x.parent) if (md(x).entity) return md(x).entity; return null; };
function pick(ev) {
  const r = canvas.getBoundingClientRect();
  const hit = scene.pick(ev.clientX - r.left, ev.clientY - r.top, (m) => m.isEnabled() && (m.isVisible || md(m).propBox) && !md(m).annotation && !md(m).sky && !!entityOf(m));
  const e = hit?.hit ? entityOf(hit.pickedMesh) : null;
  if (e) select(e.type, e.id, { point: hit.pickedPoint.asArray() }); else select(null);
}
let down = null;
canvas.addEventListener("pointerdown", (e) => { down = [e.clientX, e.clientY]; });
canvas.addEventListener("pointerup", (e) => { if (walk.active) return; if (down && Math.hypot(e.clientX - down[0], e.clientY - down[1]) < 4 && e.button === 0) pick(e); down = null; });

// ── drawing ──
function draw() {
  dirty = false;
  if (!plan) return;
  if (lightMode.active) lightMode.near(lightPoint());
  styleMode.draw(lightPoint(), state.light ? EXPOSURE : 1);
  fitLines(canvas.clientWidth, canvas.clientHeight);
  scene.render();
  labels.draw(scene, cam, canvas.clientWidth, canvas.clientHeight);
  // a mesh whose shader is still being compiled is not drawn: a large place (hundreds of meshes) came out empty in the
  // first view until something moved. Drawn again until every material is ready
  if (!scene.isReady()) dirty = true;
}
function request() { dirty = true; }
engine.runRenderLoop(() => { if (dirty) draw(); });

// ── interface ──
document.querySelectorAll("[data-view]").forEach((b) => b.addEventListener("click", () => view(b.dataset.view)));
$("b-roofs").addEventListener("click", () => { state.roofs = !state.roofs; applyFilters(); });
$("b-annot").addEventListener("click", () => { state.annot = !state.annot; applyFilters(); });
$("storey").addEventListener("change", (e) => { state.storey = e.target.value; applyFilters(); });
const layer = (k, on) => { state.layers[k] = !!on; applyFilters(); };
async function setTextures(m) {
  state.textures = TEXTURE_MODES.includes(m) ? m : "flat";
  $("textures").value = state.textures;
  useMaterials(plan.materials); applyTextures(world, state.textures);
  if (lightMode.active) lightMode.set(true, plan, world, sees, box);
  styleMode.refresh(world, state.light);
  inspect(state, highlight()); applyFilters();
  showStatus(); request();
}
$("textures").value = state.textures;
$("textures").addEventListener("change", (e) => setTextures(e.target.value));
function setLight(on) {
  state.light = !!on;
  lightMode.set(state.light, plan, world, sees, box);
  styleMode.refresh(world, state.light);
  $("b-light").classList.toggle("on", state.light);
  history.replaceState(null, "", location.search.replace(/&light=1/, "") + (state.light ? "&light=1" : ""));
  showStatus(); request();
}
$("b-light").classList.toggle("on", state.light);
$("b-light").addEventListener("click", () => setLight(!state.light));

// ── style and sky ──
const skiesOf = () => plan?.surroundings?.profiles ?? {};
const styleUrlText = () => (state.style !== "plain" ? `&style=${state.style}${state.sky ? `&sky=${state.sky}` : ""}` : "");
const lightBox = () => { const e = plan.surroundings; return e ? [[e.box[0], -15, e.box[1]], [e.box[2], 30, e.box[3]]] : box; };
async function setStyle(n, c = state.sky, url = true) {
  const skies = skiesOf(), names = Object.keys(skies);
  state.sky = names.includes(c) ? c : names[0] ?? null;
  state.style = STYLES.includes(n) && (n === "plain" || state.sky) ? n : "plain";
  const tres = state.sky ? skies[state.sky] : null;
  await styleMode.load(state.style, state.style === "plain" ? null : tres);
  styleMode.set(state.style, tres, world, lightBox(), state.light);
  $("style").value = state.style;
  $("sky").innerHTML = ""; for (const k of names) $("sky").append(new Option(k, k));
  $("sky").value = state.sky ?? ""; $("sky").disabled = !names.length;
  if (url) { history.replaceState(null, "", location.search.replace(/&style=[^&]*|&sky=[^&]*/g, "") + styleUrlText()); showStatus(); }
  request();
}
$("style").addEventListener("change", (e) => setStyle(e.target.value));
$("mapsource").addEventListener("change", (e) => { state.map = e.target.value; applyFilters(); showStatus(); });
$("sky").addEventListener("change", (e) => setStyle(state.style === "plain" ? "psx" : state.style, e.target.value));

// ── walk ──
const solids = () => {
  if (state.map === "compiled") return bspView.solids();
  const out = [];
  for (const e of reg.list) {
    if (!["room", "door", "piece", "prop", "surroundings"].includes(e.type) || (e.type === "door" && e.data.type === "broken")) continue;
    for (const o of meshesOf(e.group)) {
      const d = md(o);
      if (d.ornament || d.noCollide) continue;
      if (e.type === "room" && d.ceiling) d.headOnly = true;
      out.push(o);
    }
  }
  return out;
};
const walk = createWalk({ camera: camera, canvas: canvas, solids: solids, notify: () => { showStatus(); request(); } });
let beforeWalk = null, locked = false;
/** A GoldSrc sheet walks the GoldSrc player (goldsrc.mjs): its eye (the sheet's, or 64), box, step and jump; others the forge's. */
function walkBody() {
  if (plan?.profile?.name !== "goldsrc") return null;
  const k = plan.profile.scale, b = plan.profile.body;
  // the eye at 64: the engine's view offset, 28 over the middle of the 72 box
  return { name: "goldsrc", eye: (GOLDSRC.player.height - 8) / k, radius: b.radius, height: b.height, step: b.step, jump: GOLDSRC.player.jump / k };
}
function enterWalk({ x, y, z, heading, loop = true } = {}) {
  if (walk.active) return;
  const j = (plan.figures ?? []).find((f) => f.faction === "player"), ent = plan.rooms.find((s) => s.id === plan.entrance) ?? plan.rooms[0];
  const pos = x !== undefined ? { x, y: y ?? 0, z, heading: heading ?? 0 }
    : j ? { x: j.x, y: j.y, z: j.z, heading: j.heading ?? 0 } : { x: (ent.box[0] + ent.box[2]) / 2, y: ent.y0, z: (ent.box[1] + ent.box[3]) / 2, heading: 0 };
  beforeWalk = { roofs: state.roofs, annot: state.annot, storey: state.storey, view: currentView };
  state.roofs = true; state.annot = false; state.storey = "all"; state.sel = null; inspect(state, highlight()); applyFilters();
  if (currentView !== "3d") view("3d");
  camera.st.active = false;
  walk.enter({ ...pos, loop, body: walkBody() });
  $("b-walk").classList.add("on"); $("crosshair").style.display = $("walk-help").style.display = "block";
  resize(); showStatus();
}
function leaveWalk(backToView = true) {
  if (!walk.active) return;
  walk.leave();
  camera.st.active = true;
  $("b-walk").classList.remove("on"); $("crosshair").style.display = $("walk-help").style.display = "none";
  Object.assign(state, { roofs: beforeWalk.roofs, annot: beforeWalk.annot, storey: beforeWalk.storey });
  if (backToView) camera.set({ ortho: false, pos: camera.st.pos.asArray(), target: camera.st.target.asArray(), rotate: true });
  applyFilters(); showStatus();
}
$("b-walk").addEventListener("click", () => (walk.active ? leaveWalk() : enterWalk()));

// ── edit: the floor plan with the sheet as it is ("—"); enemies, loot and bosses, in the version that is shown (no retry) ──
const edit = createEdit({ scene: scene, canvas: canvas, camera: camera, entityOf: entityOf, plan: () => plan, place: () => currentSheet, base: (l) => sheets.get(l),
  version: () => state.version, redo: () => mount(), written: (l, h) => { if (h) sheets.set(l, h); }, notify: request });
function setEdit(on) {
  if (on && walk.active) leaveWalk();
  edit.set(on);
  // the seeds of the plan that is shown: those of the first drag would already be those of the edited one
  state.pinned = on && state.version && plan?.version ? { key: `${currentSheet}|${currentSeed}|${state.version}|${state.visit}`, base: plan.seed, visit: plan.visit, retry: plan.retry } : null;
  if (on && state.retry) { state.retry = false; return mount(); }
}
$("b-edit").addEventListener("click", () => setEdit(!edit.active));
addEventListener("keydown", (e) => { if (e.code === "Escape" && walk.active) leaveWalk(); });
document.addEventListener("pointerlockchange", () => {
  const now = document.pointerLockElement === canvas;
  if (locked && !now && walk.active) leaveWalk();
  locked = now;
});

// first plan: the written one (?plan=) or the place forged here
let firstPlan = null;
if (planUrl) {
  try {
    const r = await fetch(planUrl);
    if (!r.ok) throw new Error(`${planUrl}: HTTP ${r.status}. Was it forged? node serve.mjs --forge <sheet>`);
    firstPlan = await r.json();
    currentSheet = firstPlan.place; currentSeed = firstPlan.seed;
  } catch (e) { showError(String(e.message ?? e)); throw e; }
}
currentSheet ??= places[0] ?? "monastery";
if (!places.includes(currentSheet)) places.push(currentSheet);
const panel = createPanel({ places: places, place: currentSheet, seed: currentSeed, hour: state.hour, layers: state.layers, retry: state.retry }, {
  forge_it: (n) => mount({ seed: n }), place: (l) => mount({ sheet: l, seed: 1 }), layer: layer, hour: setHour, culprit: culprit,
  retry: (on) => { state.retry = on; mount(); },
});
const versionSelector = createVersionSelector({
  version: (id, visit) => { state.version = id; state.visit = visit; mount(); },
  all_checks: () => checkAll(sheets.get(currentSheet), currentSeed),
});
new ResizeObserver(resize).observe(container);
setHour(state.hour);
await mount({ madePlan: firstPlan });
if (await bspView.load()) { $("mapsource").disabled = false; applyFilters(); showStatus(); draw(); }

window.viewer = {
  engine: "babylon",
  ...testApi({ scene: scene, canvas: canvas, cam, world: () => world, draw: draw, styleMode: styleMode, state: state }),
  view, camera3d, select, culprit, layer, draw,
  /** Resolves once every shader of what is shown is compiled, drawn (the captures wait for it). */
  ready: async () => { await scene.whenReadyAsync(); draw(); },
  /** The sheet's framings (the good ones), setting one (by id; false if it is not there) and the current view's line. */
  framings: () => framings.list(), framing: (id) => { const b = framings.go(id); draw(); return b; }, framingLine: () => framings.line(),
  /** Edit (edit.js): set(b), move("door", id, x, z), turn(g), pin(), undo(), write(), changes(). */
  edit: {
    set: (b) => setEdit(b), changes: () => edit.changes(), editable: (type, id) => edit.editable(reg.map.get(`${type}:${id}`)),
    move: (type, id, x, z) => edit.move(reg.map.get(`${type}:${id}`), x, z), turn: (g) => edit.turn(g), pin: () => edit.pin(),
    undo: () => edit.undo(), write: () => edit.write(),
  },
  /** The "Copy" line of what is selected (null if nothing is). */
  clickedLine: () => (state.sel ? lineOf(state.sel, state.point) : null),
  annotations: (b) => { state.annot = !!b; applyFilters(); draw(); },
  roofs: (b) => { state.roofs = !!b; applyFilters(); draw(); },
  storey: (p) => { state.storey = p; applyFilters(); draw(); },
  hour: (h) => { setHour(h); draw(); },
  textures: async (m) => { await setTextures(m); draw(); },
  /** The node with the whole mock-up (Babylon: a TransformNode; the tests are better off with meshes()). */
  worldNode: () => world,
  light: (b) => { setLight(b); draw(); }, lightInfo: () => lightMode.info(),
  style: async (n, c) => { await setStyle(n, c); draw(); }, styleInfo: () => styleMode.info(),
  profileByHand: (p) => { styleMode.set(styleMode.name, p, world, lightBox(), state.light); draw(); },
  styleByHand: (e) => { styleMode.setByHand(e, world, lightBox(), state.light); draw(); },
  profile: (url) => (url ? styleMode.profileOf(url) : styleMode.profile),
  walk: {
    enter: (o = {}) => { if (walk.active) leaveWalk(false); enterWalk({ loop: false, ...o }); draw(); return walk.state(); },
    leave: () => { leaveWalk(); draw(); },
    steps: (n, keys, withDraw = true) => { for (let i = 0; i < n; i++) walk.spacing(1 / 60, keys); if (withDraw) draw(); return walk.state(); },
    look: (r, withDraw = true) => { walk.look(r); if (withDraw) draw(); },
    state: () => ({ ...walk.state(), room: roomAt(walk.state().x, walk.state().y, walk.state().z)?.id ?? null }),
  },
  seed: (n, sheet) => mount({ seed: n, sheet: sheet ?? currentSheet }),
  /** Version of the place (versions.mjs; null: the sheet as it is) and visit (null: the base; 0..VISITS-1). */
  version: (id, visit = null) => { state.version = id; state.visit = visit; return mount(); },
  currentVersion: () => ({ version: state.version, visit: state.visit }),
  checkVersions: () => checkAll(sheets.get(currentSheet), currentSeed),
  mountPlan: (p) => mount({ madePlan: p }),
  forgeSheet: (sheet, n = 1) => mount({ madePlan: forge(sheet, n) }),
  readSheet, checks: () => results, marks: () => faultMarks.info(),
  cameraInfo: () => ({ ortho: camera.ortho, target: camera.st.target.asArray(), pos: camera.st.pos.asArray(), zoom: camera.st.zoom }),
  visible: () => {
    const n = Object.fromEntries(LAYERS.map(([k]) => [k, 0]));
    for (const e of reg.list) if (e.group.isEnabled(false)) n[e.layer] += 1;
    for (const it of annot.items) if (it.obj.visible) n[it.layer] += 1;
    n.faults = faultMarks.info().visible;
    return n;
  },
  worldUv,
  /** The compiled map (bsp.js): its mode ("sheet", "compiled", "both", "differences"), and what compare.mjs said. */
  map: (m) => { state.map = m; applyFilters(); showStatus(); draw(); return state.map; }, mapInfo: () => bspView.info(),
  /** A cut: the plan of a storey, all above y (m) taken away (null: no cut); a side section along a line from [x, z] to
   *  [x, z] seen from its left, all on the near side taken away, framed from y0 to y1. */
  cut: (y) => { scene.clipPlane = y === null || y === undefined ? null : new B.Plane(0, 1, 0, -y); draw(); },
  section: (a, b, y0, y1) => {
    if (walk.active) leaveWalk(false);
    const dx = b[0] - a[0], dz = b[1] - a[1], len = Math.hypot(dx, dz) || 1, nx = dz / len, nz = -dx / len, mid = [(a[0] + b[0]) / 2, (y0 + y1) / 2, (a[1] + b[1]) / 2];
    scene.clipPlane = new B.Plane(nx, 0, nz, -(nx * mid[0] + nz * mid[2]) - 0.01);
    currentView = "section"; state.roofs = true; applyFilters();
    camera.set({ ortho: true, pos: [mid[0] + nx * 300, mid[1], mid[2] + nz * 300], target: mid, rotate: false });
    const [w, h] = sizeOf(); camera.frame([[Math.min(a[0], b[0]), y0, Math.min(a[1], b[1])], [Math.max(a[0], b[0]), y1, Math.max(a[1], b[1])]], w, h);
    draw();
  },
  get plan() { return plan; }, get currentView() { return currentView; },
};
window.VIEWER_READY = true;
