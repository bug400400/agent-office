// Agent Office 3D 场景：低多边形 Q 版办公室（Three.js，本地打包，离线可用）
import * as THREE from "./three.module.min.js";

const STATUS_COLOR = { working: "#22c55e", waiting: "#f59e0b", blocked: "#ef4444", done: "#3b82f6" };

function mat(color, opts = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.85, metalness: 0.02, ...opts });
}
function box(w, h, d, color, x = 0, y = 0, z = 0, opts) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(color, opts));
  m.position.set(x, y, z);
  m.castShadow = true; m.receiveShadow = true;
  return m;
}
function cyl(rt, rb, h, color, x = 0, y = 0, z = 0, seg = 20) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), mat(color));
  m.position.set(x, y, z);
  m.castShadow = true; m.receiveShadow = true;
  return m;
}
function ball(r, color, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(new THREE.SphereGeometry(r, 24, 18), mat(color));
  m.position.set(x, y, z);
  m.castShadow = true;
  return m;
}
function textSprite(text, { size = 44, fg = "#1f2937", bg = "rgba(255,255,255,0.92)", pad = 18 } = {}) {
  const c = document.createElement("canvas");
  const ctx = c.getContext("2d");
  ctx.font = `800 ${size}px "PingFang SC","Microsoft YaHei",sans-serif`;
  const w = Math.ceil(ctx.measureText(text).width) + pad * 2;
  c.width = w; c.height = size + pad * 1.5;
  const g = c.getContext("2d");
  g.fillStyle = bg;
  g.beginPath(); g.roundRect(2, 2, c.width - 4, c.height - 4, 22); g.fill();
  g.font = `800 ${size}px "PingFang SC","Microsoft YaHei",sans-serif`;
  g.fillStyle = fg; g.textAlign = "center"; g.textBaseline = "middle";
  g.fillText(text, c.width / 2, c.height / 2 + 2);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false }));
  const scale = 0.011;
  sp.scale.set(c.width * scale, c.height * scale, 1);
  sp.renderOrder = 10;
  return sp;
}

// Q 版小人：大头、发型、眼镜、腮红、衣服色、手臂可动
function buildPerson({ color, hairColor, glasses }) {
  const g = new THREE.Group();
  const skin = "#ffd9b3";
  // 腿和鞋
  const legL = cyl(0.09, 0.1, 0.34, "#334155", -0.13, 0.17, 0);
  const legR = cyl(0.09, 0.1, 0.34, "#334155", 0.13, 0.17, 0);
  const shoeL = box(0.17, 0.09, 0.28, "#111827", -0.13, 0.045, 0.05);
  const shoeR = box(0.17, 0.09, 0.28, "#111827", 0.13, 0.045, 0.05);
  // 身体
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.27, 0.34, 6, 18), mat(color));
  body.position.y = 0.62; body.castShadow = true;
  // 头
  const head = ball(0.35, skin, 0, 1.18, 0);
  const hair = new THREE.Mesh(
    new THREE.SphereGeometry(0.365, 24, 16, 0, Math.PI * 2, 0, Math.PI * 0.52), mat(hairColor));
  hair.position.set(0, 1.22, -0.02); hair.rotation.x = -0.18; hair.castShadow = true;
  const eyeL = ball(0.035, "#1f2937", -0.12, 1.18, 0.325);
  const eyeR = ball(0.035, "#1f2937", 0.12, 1.18, 0.325);
  const cheekL = ball(0.055, "#fda4af", -0.21, 1.09, 0.28); cheekL.scale.z = 0.4;
  const cheekR = ball(0.055, "#fda4af", 0.21, 1.09, 0.28); cheekR.scale.z = 0.4;
  g.add(legL, legR, shoeL, shoeR, body, head, hair, eyeL, eyeR, cheekL, cheekR);
  if (glasses) {
    const gm = mat("#111827", { roughness: 0.4 });
    for (const sx of [-0.13, 0.13]) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.095, 0.016, 10, 28), gm);
      ring.position.set(sx, 1.19, 0.335);
      g.add(ring);
    }
    g.add(box(0.09, 0.025, 0.02, "#111827", 0, 1.21, 0.34));
  }
  // 手臂（肩部为轴）
  function arm(side) {
    const pivot = new THREE.Group();
    pivot.position.set(0.3 * side, 0.82, 0);
    const a = cyl(0.075, 0.065, 0.42, color, 0, -0.19, 0);
    const hand = ball(0.075, skin, 0, -0.42, 0);
    pivot.add(a, hand);
    pivot.rotation.z = 0.25 * side;
    g.add(pivot);
    return pivot;
  }
  const armL = arm(-1), armR = arm(1);
  // 咖啡杯（等待时显示，挂在右手附近）
  const cup = new THREE.Group();
  cup.add(cyl(0.075, 0.06, 0.14, "#ffffff", 0, 0, 0));
  cup.add(cyl(0.078, 0.078, 0.035, "#d97706", 0, 0.045, 0));
  cup.position.set(0.42, 0.52, 0.18);
  cup.visible = false;
  g.add(cup);
  // 选中光圈
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.42, 0.52, 36),
    new THREE.MeshBasicMaterial({ color: "#2563eb", transparent: true, opacity: 0.85, side: THREE.DoubleSide }));
  ring.rotation.x = -Math.PI / 2; ring.position.y = 0.02; ring.visible = false;
  g.add(ring);
  return { group: g, armL, armR, legL, legR, cup, ring, head };
}

function buildDesk() {
  const g = new THREE.Group();
  g.add(box(1.7, 0.09, 0.85, "#b45309", 0, 0.72, 0));
  for (const [x, z] of [[-0.78, -0.34], [0.78, -0.34], [-0.78, 0.34], [0.78, 0.34]])
    g.add(box(0.08, 0.72, 0.08, "#92400e", x, 0.36, z));
  // 显示器
  const screenMat = mat("#111827", { emissive: "#0ea5e9", emissiveIntensity: 0.55, roughness: 0.35 });
  const screen = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.58, 0.05), screenMat);
  screen.position.set(0, 1.12, -0.24); screen.castShadow = true;
  g.add(screen);
  g.add(box(0.1, 0.28, 0.06, "#374151", 0, 0.86, -0.24));
  g.add(box(0.72, 0.035, 0.26, "#1f2937", 0, 0.79, 0.12)); // 键盘
  g.add(cyl(0.055, 0.045, 0.11, "#ffffff", 0.62, 0.82, 0.18)); // 桌上咖啡
  // 椅子
  const chair = new THREE.Group();
  chair.add(box(0.55, 0.08, 0.52, "#475569", 0, 0.46, 0));
  chair.add(box(0.55, 0.62, 0.08, "#475569", 0, 0.82, 0.26));
  chair.add(cyl(0.04, 0.04, 0.46, "#334155", 0, 0.23, 0));
  chair.position.set(0, 0, 0.78);
  g.add(chair);
  return { group: g, screenMat };
}

function buildRoom(scene) {
  // 地板
  const floor = new THREE.Mesh(new THREE.BoxGeometry(17, 0.18, 12), mat("#f5deb8"));
  floor.position.y = -0.09; floor.receiveShadow = true;
  scene.add(floor);
  for (let i = -8; i <= 8; i += 2) {
    const line = box(0.035, 0.012, 12, "#e3c491", i, 0.006, 0);
    line.castShadow = false; scene.add(line);
  }
  const rug = box(7.6, 0.025, 3.4, "#dbeafe", 0, 0.013, -0.2); rug.castShadow = false; scene.add(rug);
  const rug2 = box(6.4, 0.025, 2.2, "#fef3c7", -2.6, 0.013, 4.35); rug2.castShadow = false; scene.add(rug2);
  // 墙
  const wallBack = box(17, 4.6, 0.25, "#e0f2fe", 0, 2.3, -6.1); scene.add(wallBack);
  const wallLeft = box(0.25, 4.6, 12, "#fef9c3", -8.6, 2.3, 0); scene.add(wallLeft);
  // 窗户
  for (const x of [-4.6, -0.6, 3.4]) {
    scene.add(box(2.6, 1.9, 0.1, "#ffffff", x, 2.9, -5.94));
    const glass = box(2.35, 1.65, 0.06, "#bae6fd", x, 2.9, -5.9, { emissive: "#7dd3fc", emissiveIntensity: 0.35 });
    scene.add(glass);
    scene.add(box(0.07, 1.65, 0.08, "#ffffff", x, 2.9, -5.87));
    scene.add(box(2.35, 0.07, 0.08, "#ffffff", x, 2.9, -5.87));
    const sun = ball(0.26, "#fde68a", x + 0.65, 3.35, -5.84);
    sun.material = mat("#fde68a", { emissive: "#f59e0b", emissiveIntensity: 0.7 });
    scene.add(sun);
  }
  // 白板
  const board = new THREE.Group();
  board.add(box(3.1, 1.7, 0.09, "#ffffff", 0, 0, 0));
  board.add(box(3.25, 1.85, 0.05, "#94a3b8", 0, 0, -0.04));
  const cols = ["#38bdf8", "#a78bfa", "#34d399", "#f59e0b"];
  cols.forEach((c, i) => board.add(box(2.3 - i * 0.35, 0.11, 0.03, c, -0.25 + i * 0.12, 0.5 - i * 0.34, 0.07)));
  board.position.set(6.1, 2.15, -5.9);
  scene.add(board);
  // 休息区沙发
  const sofa = new THREE.Group();
  sofa.add(box(4.6, 0.55, 1.15, "#f59e0b", 0, 0.42, 0));
  sofa.add(box(4.6, 0.95, 0.32, "#fbbf24", 0, 0.85, 0.48));
  sofa.add(box(0.42, 0.75, 1.15, "#d97706", -2.35, 0.62, 0));
  sofa.add(box(0.42, 0.75, 1.15, "#d97706", 2.35, 0.62, 0));
  for (const x of [-1.45, 0, 1.45]) sofa.add(box(1.32, 0.16, 0.95, "#fcd34d", x, 0.74, -0.05));
  sofa.position.set(-2.6, 0, 4.95);
  scene.add(sofa);
  // 茶几 + 咖啡机 + 绿植
  const table = new THREE.Group();
  table.add(box(1.7, 0.08, 0.8, "#92400e", 0, 0.4, 0));
  for (const [x, z] of [[-0.75, -0.3], [0.75, -0.3], [-0.75, 0.3], [0.75, 0.3]])
    table.add(box(0.07, 0.4, 0.07, "#78350f", x, 0.2, z));
  table.add(cyl(0.07, 0.055, 0.12, "#ffffff", -0.4, 0.5, 0));
  table.add(cyl(0.07, 0.055, 0.12, "#ffffff", 0.35, 0.5, 0.12));
  table.position.set(-2.6, 0, 3.55);
  scene.add(table);
  const coffeeBar = new THREE.Group();
  coffeeBar.add(box(1.5, 0.95, 0.7, "#e7e5e4", 0, 0.48, 0));
  coffeeBar.add(box(0.55, 0.62, 0.5, "#1f2937", -0.3, 1.27, 0));
  coffeeBar.add(box(0.4, 0.16, 0.36, "#ef4444", -0.3, 1.62, 0));
  coffeeBar.add(cyl(0.06, 0.05, 0.11, "#ffffff", 0.42, 1.02, 0.1));
  coffeeBar.position.set(3.4, 0, 5.15);
  scene.add(coffeeBar);
  for (const [x, z, s] of [[-7.7, 5.1, 1.15], [7.8, -5.1, 1.3], [7.8, 5.1, 1], [-7.7, -5.1, 0.9]]) {
    const plant = new THREE.Group();
    plant.add(cyl(0.3, 0.23, 0.5, "#b45309", 0, 0.25, 0));
    plant.add(ball(0.48, "#22c55e", 0, 1.0, 0));
    plant.add(ball(0.36, "#16a34a", -0.3, 0.8, 0.12));
    plant.add(ball(0.34, "#4ade80", 0.3, 0.85, -0.1));
    plant.position.set(x, 0, z); plant.scale.setScalar(s);
    scene.add(plant);
  }
  // 老板办公室角落
  const bossZone = box(3.6, 0.03, 3.1, "#ede9fe", -6.4, 0.016, -3.9); bossZone.castShadow = false; scene.add(bossZone);
  const bossDesk = buildDesk();
  bossDesk.group.position.set(-6.4, 0, -4.35);
  bossDesk.screenMat.emissive.set("#8b5cf6");
  scene.add(bossDesk.group);
  const bossLabel = textSprite("老板办公室", { size: 40, fg: "#5b21b6" });
  bossLabel.position.set(-6.4, 3.05, -5.6);
  scene.add(bossLabel);
  const loungeLabel = textSprite("休息区", { size: 40, fg: "#92400e" });
  loungeLabel.position.set(-2.6, 2.5, 5.5);
  scene.add(loungeLabel);
}

export function initOffice3D(container, onSelect) {
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true });
  } catch (e) {
    return null;
  }
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  container.appendChild(renderer.domElement);
  renderer.domElement.style.cssText = "width:100%;height:100%;display:block;touch-action:none;cursor:grab";

  const scene = new THREE.Scene();
  scene.background = new THREE.Color("#dbeafe");
  scene.fog = new THREE.Fog("#dbeafe", 30, 55);
  const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 100);

  scene.add(new THREE.HemisphereLight("#ffffff", "#fde68a", 1.05));
  const sun = new THREE.DirectionalLight("#ffffff", 2.1);
  sun.position.set(7, 13, 7);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.left = -12; sun.shadow.camera.right = 12;
  sun.shadow.camera.top = 10; sun.shadow.camera.bottom = -10;
  scene.add(sun);
  scene.add(new THREE.AmbientLight("#ffffff", 0.35));

  buildRoom(scene);

  // 老板
  const boss = buildPerson({ color: "#7c3aed", hairColor: "#111827", glasses: false });
  boss.group.position.set(-6.4, 0, -3.35);
  boss.group.rotation.y = Math.PI;
  scene.add(boss.group);
  const bossName = textSprite("老板（你）", { size: 40 });
  bossName.position.set(-6.4, 2.05, -3.35);
  scene.add(bossName);

  const employees = new Map(); // id -> record
  const bubbleLayer = document.createElement("div");
  bubbleLayer.style.cssText = "position:absolute;inset:0;overflow:hidden;pointer-events:none";
  container.appendChild(bubbleLayer);

  function deskPos(i) {
    const col = i % 4, row = Math.floor(i / 4);
    return new THREE.Vector3(-4.35 + col * 2.9, 0, -1.55 + row * 2.75);
  }
  function loungePos(i) {
    return new THREE.Vector3(-4.9 + (i % 6) * 1.45, 0, 4.15 - Math.floor(i / 6) * 0.2);
  }

  function makeRecord(emp, index) {
    const desk = buildDesk();
    const dp = deskPos(index);
    desk.group.position.copy(dp);
    scene.add(desk.group);
    const person = buildPerson(emp);
    const lp = loungePos(index);
    person.group.position.copy(lp);
    person.group.userData.empId = emp.id;
    person.group.traverse(o => { o.userData.empId = emp.id; });
    scene.add(person.group);
    const name = textSprite(emp.name, { size: 42 });
    scene.add(name);
    const bang = textSprite("!", { size: 64, fg: "#ffffff", bg: "rgba(239,68,68,0.95)", pad: 22 });
    bang.visible = false;
    scene.add(bang);
    const bubble = document.createElement("div");
    bubble.style.cssText = "position:absolute;transform:translate(-50%,-100%);background:#fff;color:#374151;" +
      "border-radius:10px;padding:3px 9px;font-size:11px;font-weight:700;box-shadow:0 3px 10px rgba(0,0,0,.16);" +
      "white-space:nowrap;max-width:180px;overflow:hidden;text-overflow:ellipsis";
    bubbleLayer.appendChild(bubble);
    return {
      id: emp.id, index, desk, person, name, bang, bubble,
      sig: "", status: "waiting", target: lp.clone(), faceY: 0, phase: Math.random() * 6.28,
    };
  }

  function disposeRecord(rec) {
    scene.remove(rec.desk.group, rec.person.group, rec.name, rec.bang);
    rec.bubble.remove();
  }

  let selectedId = null;
  function sync(state, selId) {
    selectedId = selId;
    const seen = new Set();
    state.employees.forEach((emp, i) => {
      seen.add(emp.id);
      let rec = employees.get(emp.id);
      const sig = [emp.name, emp.color, emp.hairColor, emp.glasses].join("|");
      if (!rec || rec.sig !== sig) {
        const oldPos = rec?.person.group.position.clone();
        if (rec) disposeRecord(rec);
        rec = makeRecord(emp, i);
        if (oldPos) rec.person.group.position.copy(oldPos);
        rec.sig = sig;
        employees.set(emp.id, rec);
      }
      rec.index = i;
      rec.status = emp.status;
      const dp = deskPos(i);
      rec.desk.group.position.copy(dp);
      if (emp.status === "waiting") {
        rec.target = loungePos(i);
        rec.faceY = 0.25;
      } else {
        rec.target = new THREE.Vector3(dp.x, 0, dp.z + 0.78);
        rec.faceY = Math.PI;
      }
      rec.person.cup.visible = emp.status === "waiting";
      rec.person.ring.visible = emp.id === selId;
      rec.bang.visible = emp.status === "blocked";
      rec.desk.screenMat.emissive.set(
        emp.status === "working" ? "#0ea5e9" :
        emp.status === "blocked" ? "#ef4444" :
        emp.status === "done" ? "#22c55e" : "#334155");
      rec.desk.screenMat.emissiveIntensity = emp.status === "waiting" ? 0.15 : 0.65;
      rec.bubble.textContent = emp.bubble || "";
      rec.bubble.style.borderBottom = `3px solid ${STATUS_COLOR[emp.status] || "#94a3b8"}`;
    });
    for (const [id, rec] of employees) {
      if (!seen.has(id)) { disposeRecord(rec); employees.delete(id); }
    }
  }

  // 简单轨道视角：拖拽旋转 + 滚轮/双指缩放
  let azimuth = 0, polar = 0.92, radius = 19;
  const center = new THREE.Vector3(0, 0.6, 0.2);
  function placeCamera() {
    camera.position.set(
      center.x + radius * Math.sin(polar) * Math.sin(azimuth),
      center.y + radius * Math.cos(polar),
      center.z + radius * Math.sin(polar) * Math.cos(azimuth));
    camera.lookAt(center);
  }
  const pointers = new Map();
  let downAt = null, pinchDist = 0;
  const el = renderer.domElement;
  el.addEventListener("pointerdown", e => {
    el.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    downAt = { x: e.clientX, y: e.clientY, t: Date.now() };
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      pinchDist = Math.hypot(a.x - b.x, a.y - b.y);
    }
  });
  el.addEventListener("pointermove", e => {
    if (!pointers.has(e.pointerId)) return;
    const prev = pointers.get(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 1) {
      azimuth -= (e.clientX - prev.x) * 0.005;
      polar = THREE.MathUtils.clamp(polar - (e.clientY - prev.y) * 0.004, 0.45, 1.25);
      azimuth = THREE.MathUtils.clamp(azimuth, -1.05, 1.05);
    } else if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinchDist) radius = THREE.MathUtils.clamp(radius * pinchDist / d, 10, 26);
      pinchDist = d;
    }
  });
  function endPointer(e) {
    const wasClick = downAt && pointers.size === 1 &&
      Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y) < 6 && Date.now() - downAt.t < 400;
    pointers.delete(e.pointerId);
    if (wasClick) pick(e);
    downAt = null;
  }
  el.addEventListener("pointerup", endPointer);
  el.addEventListener("pointercancel", e => pointers.delete(e.pointerId));
  el.addEventListener("wheel", e => {
    e.preventDefault();
    radius = THREE.MathUtils.clamp(radius + e.deltaY * 0.02, 10, 26);
  }, { passive: false });

  const ray = new THREE.Raycaster();
  function pick(e) {
    const r = el.getBoundingClientRect();
    const v = new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(v, camera);
    const groups = [...employees.values()].map(rec => rec.person.group);
    const hit = ray.intersectObjects(groups, true)[0];
    if (hit?.object.userData.empId) onSelect(hit.object.userData.empId);
  }

  function resize() {
    const w = container.clientWidth, h = container.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  new ResizeObserver(resize).observe(container);
  resize();

  const clock = new THREE.Clock();
  const tmpV = new THREE.Vector3();
  let running = true, visible = true;
  function animate() {
    if (!running) return;
    requestAnimationFrame(animate);
    if (!visible || document.hidden) return;
    const dt = Math.min(clock.getDelta(), 0.05);
    const t = clock.elapsedTime;
    placeCamera();
    // 老板招手
    boss.armR.rotation.x = -2.4 + Math.sin(t * 3.2) * 0.35;
    boss.armL.rotation.x = Math.sin(t * 1.4) * 0.12;
    boss.group.position.y = Math.abs(Math.sin(t * 1.8)) * 0.03;

    for (const rec of employees.values()) {
      const p = rec.person.group;
      const toTarget = tmpV.copy(rec.target).sub(p.position); toTarget.y = 0;
      const dist = toTarget.length();
      const walking = dist > 0.06;
      if (walking) {
        const step = Math.min(dist, dt * 2.6);
        p.position.addScaledVector(toTarget.normalize(), step);
        const wantY = Math.atan2(toTarget.x, toTarget.z);
        let dy = wantY - p.rotation.y;
        while (dy > Math.PI) dy -= Math.PI * 2;
        while (dy < -Math.PI) dy += Math.PI * 2;
        p.rotation.y += dy * Math.min(1, dt * 10);
        p.position.y = Math.abs(Math.sin(t * 11 + rec.phase)) * 0.07;
        rec.person.legL.rotation.x = Math.sin(t * 11 + rec.phase) * 0.7;
        rec.person.legR.rotation.x = -Math.sin(t * 11 + rec.phase) * 0.7;
        rec.person.armL.rotation.x = -Math.sin(t * 11 + rec.phase) * 0.6;
        rec.person.armR.rotation.x = Math.sin(t * 11 + rec.phase) * 0.6;
      } else {
        let dy = rec.faceY - p.rotation.y;
        while (dy > Math.PI) dy -= Math.PI * 2;
        while (dy < -Math.PI) dy += Math.PI * 2;
        p.rotation.y += dy * Math.min(1, dt * 8);
        rec.person.legL.rotation.x *= 0.8;
        rec.person.legR.rotation.x *= 0.8;
        if (rec.status === "working") {
          p.position.y = Math.abs(Math.sin(t * 7 + rec.phase)) * 0.025;
          rec.person.armL.rotation.x = -1.15 + Math.sin(t * 13 + rec.phase) * 0.38;
          rec.person.armR.rotation.x = -1.15 + Math.sin(t * 13 + rec.phase + Math.PI) * 0.38;
        } else if (rec.status === "waiting") {
          p.position.y = 0;
          p.rotation.z = Math.sin(t * 1.6 + rec.phase) * 0.045;
          rec.person.armR.rotation.x = -0.85 + Math.sin(t * 1.1 + rec.phase) * 0.16; // 端咖啡
          rec.person.armL.rotation.x = Math.sin(t * 1.3 + rec.phase) * 0.14;
        } else if (rec.status === "blocked") {
          p.position.y = 0;
          p.position.x = rec.target.x + Math.sin(t * 26) * 0.03;
          rec.person.armL.rotation.x = -2.6 + Math.sin(t * 9) * 0.3;
          rec.person.armR.rotation.x = -2.6 - Math.sin(t * 9) * 0.3;
        } else if (rec.status === "done") {
          p.position.y = Math.abs(Math.sin(t * 6 + rec.phase)) * 0.16;
          rec.person.armL.rotation.x = -2.9;
          rec.person.armR.rotation.x = -2.9;
        }
        if (rec.status !== "waiting") p.rotation.z = 0;
      }
      // 名字 / 感叹号跟随
      rec.name.position.set(p.position.x, p.position.y + 1.78, p.position.z);
      rec.bang.position.set(p.position.x + 0.42, p.position.y + 1.95 + Math.sin(t * 5) * 0.06, p.position.z);
      // 气泡投影
      tmpV.set(p.position.x, p.position.y + 2.12, p.position.z).project(camera);
      const w = container.clientWidth, h = container.clientHeight;
      rec.bubble.style.left = ((tmpV.x * 0.5 + 0.5) * w) + "px";
      rec.bubble.style.top = ((-tmpV.y * 0.5 + 0.5) * h) + "px";
      rec.bubble.style.display = tmpV.z < 1 ? "" : "none";
    }
    renderer.render(scene, camera);
  }
  animate();

  return {
    sync,
    setVisible(v) { visible = v; if (v) { resize(); clock.getDelta(); } },
    dispose() { running = false; renderer.dispose(); container.innerHTML = ""; },
  };
}
