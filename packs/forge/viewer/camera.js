// Forge viewer (Babylon): the camera and its handling, what in three were the two cameras and OrbitControls. A single
// Babylon camera that goes from orthographic (plan, iso) to perspective (3D, walk), and its own mouse handling:
//   - plan: dragging (left or right) pans, the wheel zooms; north up (up = -Z);
//   - iso and 3D: left turns around the point being looked at, right pans, the wheel zooms.
// The state is { pos, target, upper, zoom } in metres; changed() says to draw again.
import { B } from "./engine.js";

/** Field of view (degrees), near and far of the perspective; far of the orthographic; distance of the orthographic. */
export const FOV = 50, NEAR = 0.3, FAR = 1500, FAR_ORTHO = 2600, ORTHO_DISTANCE = 900;
/** Wheel speed (like OrbitControls' zoomSpeed, 1.2). */
export const WHEEL = 1.2;

export function createCamera(scene, canvas, changed) {
  const cam = new B.TargetCamera("cam", new B.Vector3(0, 10, 10), scene);
  cam.fov = (FOV * Math.PI) / 180; cam.fovMode = B.Camera.FOVMODE_VERTICAL_FIXED; cam.minZ = NEAR; cam.maxZ = FAR;
  const st = { ortho: true, pos: new B.Vector3(0, 300, 0), target: new B.Vector3(), upper: new B.Vector3(0, 0, -1), zoom: 1, base: [-50, 50, 50, -50], rotate: false, active: true };

  /** Sets Babylon's camera from the state. */
  function apply() {
    if (st.ortho) {
      cam.mode = B.Camera.ORTHOGRAPHIC_CAMERA;
      const [l, r, t, b] = st.base, cx = (l + r) / 2, cy = (t + b) / 2, hw = (r - l) / 2 / st.zoom, hh = (t - b) / 2 / st.zoom;
      cam.orthoLeft = cx - hw; cam.orthoRight = cx + hw; cam.orthoTop = cy + hh; cam.orthoBottom = cy - hh;
      // the orthographic camera is put far behind (so it does not cut what is in front of it), looking the same way
      const d = st.pos.subtract(st.target).normalize();
      cam.position.copyFrom(st.target.add(d.scale(ORTHO_DISTANCE)));
      cam.minZ = 1; cam.maxZ = FAR_ORTHO;
    } else {
      cam.mode = B.Camera.PERSPECTIVE_CAMERA;
      cam.position.copyFrom(st.pos);
      cam.maxZ = FAR;
    }
    cam.upVector.copyFrom(st.upper);
    cam.setTarget(st.target.clone());
    cam.computeWorldMatrix(true);
    changed();
  }

  // ── mouse ──
  let button = -1, last = null;
  canvas.addEventListener("contextmenu", (e) => e.preventDefault());
  canvas.addEventListener("pointerdown", (e) => { if (!st.active) return; button = e.button; last = [e.clientX, e.clientY]; canvas.setPointerCapture(e.pointerId); });
  canvas.addEventListener("pointerup", (e) => { button = -1; canvas.releasePointerCapture?.(e.pointerId); });
  canvas.addEventListener("pointermove", (e) => {
    if (!st.active || button < 0 || !last) return;
    const dx = e.clientX - last[0], dy = e.clientY - last[1];
    last = [e.clientX, e.clientY];
    if (button === 0 && st.rotate) orbit(dx, dy); else if (button === 0 || button === 2) pan(dx, dy);
    else if (button === 1) dolly(dy > 0 ? 1.02 : 1 / 1.02);
  });
  canvas.addEventListener("wheel", (e) => {
    if (!st.active) return;
    e.preventDefault();
    dolly(Math.pow(0.95, WHEEL * (e.deltaY < 0 ? 1 : -1)));
  }, { passive: false });

  /** Turns around the target (like OrbitControls: 2π per canvas height). */
  function orbit(dx, dy) {
    const h = canvas.clientHeight || 1, off = st.pos.subtract(st.target), r = off.length();
    let theta = Math.atan2(off.x, off.z), phi = Math.acos(Math.max(-1, Math.min(1, off.y / r)));
    theta -= (2 * Math.PI * dx) / h; phi = Math.max(0.01, Math.min(Math.PI - 0.01, phi - (2 * Math.PI * dy) / h));
    st.pos = st.target.add(new B.Vector3(r * Math.sin(phi) * Math.sin(theta), r * Math.cos(phi), r * Math.sin(phi) * Math.cos(theta)));
    apply();
  }
  /** Moves in the screen's plane what is being dragged. */
  function pan(dx, dy) {
    const h = canvas.clientHeight || 1, w = canvas.clientWidth || 1;
    let perPx;
    if (st.ortho) perPx = (st.base[1] - st.base[0]) / st.zoom / w;
    else perPx = (2 * st.pos.subtract(st.target).length() * Math.tan(cam.fov / 2)) / h;
    const m = cam.getWorldMatrix(), right = B.Vector3.TransformNormal(new B.Vector3(1, 0, 0), m).normalize(), up = B.Vector3.TransformNormal(new B.Vector3(0, 1, 0), m).normalize();
    // dragging to the right takes the scene to the right: the camera goes to the left
    const d = right.scale(-dx * perPx).add(up.scale(dy * perPx));
    st.pos.addInPlace(d); st.target.addInPlace(d);
    apply();
  }
  /** Zooms in (k < 1) or out: the perspective towards the target; the orthographic with its zoom. */
  function dolly(k) {
    if (st.ortho) st.zoom = Math.max(0.05, Math.min(200, st.zoom / k));
    else st.pos = st.target.add(st.pos.subtract(st.target).scale(k));
    apply();
  }

  return {
    cam, st, apply,
    /** Switches to orthographic (base: [left, right, top, bottom] in m, without zoom) or perspective. */
    set({ ortho: ortho, pos, target: target, upper: up = [0, 1, 0], rotate: rotate, base }) {
      st.ortho = ortho; st.pos = new B.Vector3(...pos); st.target = new B.Vector3(...target); st.upper = new B.Vector3(...up); st.rotate = rotate;
      if (base) st.base = base;
      st.zoom = 1;
      apply();
    },
    /** Frames the orthographic camera on a box [[x0,y0,z0],[x1,y1,z1]] (measures its corners in camera space). */
    frame(box, width, height) {
      st.zoom = 1; st.base = [-1, 1, 1, -1]; apply();
      const v = cam.getViewMatrix(), mn = [1e9, 1e9], mx = [-1e9, -1e9];
      for (let i = 0; i < 8; i++) {
        const p = B.Vector3.TransformCoordinates(new B.Vector3(box[i & 1 ? 1 : 0][0], box[i & 2 ? 1 : 0][1], box[i & 4 ? 1 : 0][2]), v);
        mn[0] = Math.min(mn[0], p.x); mn[1] = Math.min(mn[1], p.y); mx[0] = Math.max(mx[0], p.x); mx[1] = Math.max(mx[1], p.y);
      }
      let w = (mx[0] - mn[0]) * 1.06, h = (mx[1] - mn[1]) * 1.06;
      const asp = width / height;
      if (w / h > asp) h = w / asp; else w = h * asp;
      const cx = (mx[0] + mn[0]) / 2, cy = (mx[1] + mn[1]) / 2;
      st.base = [cx - w / 2, cx + w / 2, cy + h / 2, cy - h / 2];
      apply();
    },
    /** The camera for walking: the eye and where it looks (yaw, pitch as in three: YXZ). */
    eye(x, y, z, yaw, pitch, fov, near) {
      st.ortho = false; cam.mode = B.Camera.PERSPECTIVE_CAMERA;
      cam.fov = (fov * Math.PI) / 180; cam.minZ = near; cam.maxZ = FAR;
      const f = new B.Vector3(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch));
      cam.position.set(x, y, z); cam.upVector.set(0, 1, 0); cam.setTarget(cam.position.add(f)); cam.computeWorldMatrix(true);
      st.pos = cam.position.clone(); st.target = cam.position.add(f.scale(4)); st.upper = new B.Vector3(0, 1, 0);
      changed();
    },
    /** Back to the normal perspective (after walking). */
    normal() { cam.fov = (FOV * Math.PI) / 180; cam.minZ = NEAR; },
    get ortho() { return st.ortho; },
  };
}
