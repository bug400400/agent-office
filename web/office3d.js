// Agent Office 3D 场景：低多边形 Q 版办公室（Three.js，本地打包，离线可用）
import * as THREE from "./three.module.min.js";

const STATUS_COLOR = { working: "#22c55e", waiting: "#f59e0b", blocked: "#ef4444", done: "#3b82f6" };

function mat(color, opts = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.62, metalness: 0.05, ...opts });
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
function textSprite(text, { size = 44, fg = "#f8fafc", bg = "rgba(15,23,42,0.82)", pad = 18 } = {}) {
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

function codeTexture() {
  const c = document.createElement("canvas"); c.width = 256; c.height = 160;
  const g = c.getContext("2d");
  g.fillStyle = "#0b1220"; g.fillRect(0, 0, 256, 160);
  const cols = ["#38bdf8", "#a78bfa", "#34d399", "#fbbf24", "#f472b6", "#e2e8f0"];
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let row = 0; row < 11; row++) {
    let x = 14 + (row % 3) * 16;
    while (x < 215) {
      const w = 18 + rnd() * 52;
      g.fillStyle = cols[Math.floor(rnd() * cols.length)];
      g.globalAlpha = 0.55 + rnd() * 0.45;
      g.beginPath(); g.roundRect(x, 14 + row * 13, w, 5.5, 3); g.fill();
      x += w + 9;
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
const SCREEN_TEX = typeof document !== "undefined" ? codeTexture() : null;

function buildDesk() {
  const g = new THREE.Group();
  g.add(box(1.7, 0.09, 0.85, "#3f2d20", 0, 0.72, 0));
  for (const [x, z] of [[-0.78, -0.34], [0.78, -0.34], [-0.78, 0.34], [0.78, 0.34]])
    g.add(box(0.08, 0.72, 0.08, "#1f2937", x, 0.36, z));
  // 显示器
  const screenMat = new THREE.MeshStandardMaterial({
    color: "#0b1220", emissive: "#ffffff", emissiveMap: SCREEN_TEX, emissiveIntensity: 0.9, roughness: 0.3 });
  const screen = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.58, 0.05), screenMat);
  screen.position.set(0, 1.12, -0.24); screen.castShadow = true;
  g.add(screen);
  g.add(box(0.1, 0.28, 0.06, "#374151", 0, 0.86, -0.24));
  g.add(box(0.72, 0.035, 0.26, "#1f2937", 0, 0.79, 0.12)); // 键盘
  g.add(cyl(0.055, 0.045, 0.11, "#f8fafc", 0.62, 0.82, 0.18)); // 桌上咖啡
  // 台灯：暖光光晕
  g.add(cyl(0.035, 0.05, 0.34, "#1f2937", -0.68, 0.94, -0.22));
  const lampShade = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.16, 24, 1, true),
    mat("#f59e0b", { emissive: "#f59e0b", emissiveIntensity: 1.6, side: THREE.DoubleSide }));
  lampShade.position.set(-0.68, 1.16, -0.22);
  g.add(lampShade);
  // 椅子
  const chair = new THREE.Group();
  chair.add(box(0.55, 0.08, 0.52, "#134e4a", 0, 0.46, 0));
  chair.add(box(0.55, 0.62, 0.08, "#0f766e", 0, 0.82, 0.26));
  chair.add(cyl(0.04, 0.04, 0.46, "#334155", 0, 0.23, 0));
  chair.position.set(0, 0, 0.78);
  g.add(chair);
  return { group: g, screenMat };
}


function cityTexture() {
  const c = document.createElement("canvas"); c.width = 1024; c.height = 384;
  const g = c.getContext("2d");
  const sky = g.createLinearGradient(0, 0, 0, 384);
  sky.addColorStop(0, "#0b1026"); sky.addColorStop(0.55, "#1e1b4b"); sky.addColorStop(1, "#7c2d12");
  g.fillStyle = sky; g.fillRect(0, 0, 1024, 384);
  // 星星 + 月亮
  let seed = 13; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  g.fillStyle = "#e0e7ff";
  for (let i = 0; i < 130; i++) { g.globalAlpha = 0.25 + rnd() * 0.75; g.fillRect(rnd() * 1024, rnd() * 190, 2, 2); }
  g.globalAlpha = 1;
  const moon = g.createRadialGradient(880, 66, 6, 880, 66, 58);
  moon.addColorStop(0, "rgba(254,249,195,1)"); moon.addColorStop(0.35, "rgba(253,224,171,0.9)"); moon.addColorStop(1, "rgba(253,224,171,0)");
  g.fillStyle = moon; g.beginPath(); g.arc(880, 66, 58, 0, 7); g.fill();
  // 楼群剪影 + 万家灯火
  for (let layer = 0; layer < 2; layer++) {
    let x = -20;
    while (x < 1044) {
      const w = 46 + rnd() * 90, h = (layer ? 120 : 80) + rnd() * (layer ? 190 : 130);
      g.fillStyle = layer ? "#0f172a" : "#1e293b";
      g.fillRect(x, 384 - h, w, h);
      for (let wy = 384 - h + 12; wy < 372; wy += 15)
        for (let wx = x + 7; wx < x + w - 8; wx += 13)
          if (rnd() > 0.52) {
            g.fillStyle = rnd() > 0.22 ? "#fbbf24" : "#67e8f9";
            g.globalAlpha = 0.5 + rnd() * 0.5;
            g.fillRect(wx, wy, 6, 8);
          }
      g.globalAlpha = 1;
      if (rnd() > 0.72) { g.fillStyle = "#f87171"; g.beginPath(); g.arc(x + w / 2, 384 - h - 4, 3.2, 0, 7); g.fill(); }
      x += w + 4 + rnd() * 16;
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function neonSign(text, color) {
  const c = document.createElement("canvas"); c.width = 640; c.height = 150;
  const g = c.getContext("2d");
  g.font = '900 84px "PingFang SC","Microsoft YaHei",sans-serif';
  g.textAlign = "center"; g.textBaseline = "middle";
  g.shadowColor = color; g.shadowBlur = 34;
  g.strokeStyle = color; g.lineWidth = 3.5;
  g.strokeText(text, 320, 78); g.strokeText(text, 320, 78);
  g.fillStyle = "#ffffff"; g.shadowBlur = 12;
  g.fillText(text, 320, 78);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 0.8),
    new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false }));
  return m;
}

function buildRoom(scene) {
  // 深色抛光地板 + 反光感
  const floor = new THREE.Mesh(new THREE.BoxGeometry(17.4, 0.18, 12.4),
    new THREE.MeshStandardMaterial({ color: "#241a14", roughness: 0.32, metalness: 0.18 }));
  floor.position.y = -0.09; floor.receiveShadow = true;
  scene.add(floor);
  for (let i = -8; i <= 8; i += 2) {
    const line = box(0.03, 0.012, 12.4, "#3a2a1e", i, 0.006, 0);
    line.castShadow = false; scene.add(line);
  }
  // 地毯（深蓝/暖黄，带边框）
  const rug = box(8.6, 0.03, 4.4, "#172554", 0.4, 0.015, -0.1); rug.castShadow = false; scene.add(rug);
  const rugEdge = box(8.9, 0.02, 4.7, "#0ea5e9", 0.4, 0.008, -0.1, { emissive: "#0284c7", emissiveIntensity: 0.35 });
  rugEdge.castShadow = false; scene.add(rugEdge);
  const rug2 = box(6.8, 0.03, 2.5, "#451a03", -2.6, 0.015, 4.35); rug2.castShadow = false; scene.add(rug2);
  // 霓虹灯带（过道两侧）
  for (const [x, z, w, d, c] of [
    [0.4, 2.32, 8.9, 0.07, "#22d3ee"], [0.4, -2.52, 8.9, 0.07, "#a78bfa"],
    [-4.35, 4.35, 0.07, 2.5, "#f59e0b"], [8.35, 0, 0.07, 12.2, "#22d3ee"]]) {
    const strip = box(w, 0.035, d, c, x, 0.03, z, { emissive: c, emissiveIntensity: 2.2 });
    strip.castShadow = false; scene.add(strip);
  }
  // 玻璃幕墙 + 城市夜景
  const city = new THREE.Mesh(new THREE.PlaneGeometry(30, 11),
    new THREE.MeshBasicMaterial({ map: cityTexture() }));
  city.position.set(0, 3.4, -11.5);
  scene.add(city);
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: "#7dd3fc", transparent: true, opacity: 0.13, roughness: 0.08, metalness: 0.1 });
  const glass = new THREE.Mesh(new THREE.PlaneGeometry(17.4, 5.2), glassMat);
  glass.position.set(0, 2.6, -6.15);
  scene.add(glass);
  for (let x = -8.7; x <= 8.71; x += 2.175) scene.add(box(0.09, 5.2, 0.12, "#0f172a", x, 2.6, -6.12));
  scene.add(box(17.4, 0.14, 0.14, "#0f172a", 0, 5.18, -6.12));
  scene.add(box(17.4, 0.3, 0.16, "#111827", 0, 0.15, -6.12));
  // 左侧深色墙 + 霓虹招牌
  scene.add(box(0.25, 5.2, 12.4, "#111827", -8.82, 2.6, 0));
  const sign = neonSign("AGENT OFFICE", "#22d3ee");
  sign.position.set(-8.66, 3.7, -0.6); sign.rotation.y = Math.PI / 2;
  scene.add(sign);
  const sign2 = neonSign("老板办公室", "#c084fc");
  sign2.scale.setScalar(0.72);
  sign2.position.set(-6.4, 3.35, -5.95);
  scene.add(sign2);
  // 白板（发光）
  const board = new THREE.Group();
  board.add(box(3.1, 1.7, 0.09, "#0f172a", 0, 0, 0));
  const boardFace = new THREE.Mesh(new THREE.PlaneGeometry(2.95, 1.55),
    new THREE.MeshStandardMaterial({ color: "#0b1220", emissive: "#ffffff", emissiveMap: SCREEN_TEX, emissiveIntensity: 0.75 }));
  boardFace.position.z = 0.06;
  board.add(boardFace);
  board.position.set(6.2, 2.3, -5.95);
  scene.add(board);
  // 吊灯：灯罩 + 发光球 + 光锥
  for (const [x, z] of [[-4.2, -0.6], [0.4, -0.6], [5, -0.6], [-2.6, 4.2]]) {
    const lamp = new THREE.Group();
    lamp.add(cyl(0.02, 0.02, 1.5, "#0f172a", 0, 0.75, 0));
    const shade = new THREE.Mesh(new THREE.ConeGeometry(0.42, 0.42, 28, 1, true),
      mat("#111827", { emissive: "#f59e0b", emissiveIntensity: 0.55, side: THREE.DoubleSide }));
    shade.position.y = 0.05;
    lamp.add(shade);
    const bulb = ball(0.13, "#fde68a", 0, -0.1, 0);
    bulb.material = mat("#fde68a", { emissive: "#fbbf24", emissiveIntensity: 3.2 });
    lamp.add(bulb);
    const cone = new THREE.Mesh(new THREE.ConeGeometry(1.55, 3.1, 28, 1, true),
      new THREE.MeshBasicMaterial({ color: "#fbbf24", transparent: true, opacity: 0.055,
        blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    cone.position.y = -1.68;
    lamp.add(cone);
    lamp.position.set(x, 4.55, z);
    scene.add(lamp);
  }
  // 休息区：深青色丝绒沙发
  const sofa = new THREE.Group();
  sofa.add(box(4.6, 0.55, 1.15, "#134e4a", 0, 0.42, 0));
  sofa.add(box(4.6, 0.95, 0.32, "#0f766e", 0, 0.85, 0.48));
  sofa.add(box(0.42, 0.75, 1.15, "#115e59", -2.35, 0.62, 0));
  sofa.add(box(0.42, 0.75, 1.15, "#115e59", 2.35, 0.62, 0));
  for (const x of [-1.45, 0, 1.45]) sofa.add(box(1.32, 0.16, 0.95, "#14b8a6", x, 0.74, -0.05));
  for (const [x, c] of [[-1.7, "#f59e0b"], [0.2, "#e11d48"], [1.8, "#7c3aed"]]) {
    const pillow = box(0.52, 0.52, 0.16, c, x, 0.92, 0.3);
    pillow.rotation.x = -0.25; pillow.rotation.z = 0.12;
    sofa.add(pillow);
  }
  sofa.position.set(-2.6, 0, 4.95);
  scene.add(sofa);
  // 茶几 + 咖啡吧台 + 绿植
  const table = new THREE.Group();
  table.add(box(1.7, 0.08, 0.8, "#1f2937", 0, 0.4, 0));
  for (const [x, z] of [[-0.75, -0.3], [0.75, -0.3], [-0.75, 0.3], [0.75, 0.3]])
    table.add(box(0.07, 0.4, 0.07, "#0f172a", x, 0.2, z));
  table.add(cyl(0.07, 0.055, 0.12, "#f8fafc", -0.4, 0.5, 0));
  table.add(cyl(0.07, 0.055, 0.12, "#f8fafc", 0.35, 0.5, 0.12));
  table.position.set(-2.6, 0, 3.55);
  scene.add(table);
  const coffeeBar = new THREE.Group();
  coffeeBar.add(box(1.6, 0.95, 0.72, "#1e293b", 0, 0.48, 0));
  coffeeBar.add(box(1.66, 0.07, 0.78, "#f59e0b", 0, 0.99, 0, { emissive: "#b45309", emissiveIntensity: 0.4 }));
  coffeeBar.add(box(0.55, 0.62, 0.5, "#0f172a", -0.3, 1.34, 0));
  coffeeBar.add(box(0.4, 0.16, 0.36, "#e11d48", -0.3, 1.7, 0, { emissive: "#e11d48", emissiveIntensity: 0.7 }));
  coffeeBar.add(cyl(0.06, 0.05, 0.11, "#f8fafc", 0.42, 1.08, 0.1));
  coffeeBar.position.set(3.4, 0, 5.15);
  scene.add(coffeeBar);
  for (const [x, z, s] of [[-7.9, 5.2, 1.2], [7.9, -5.2, 1.35], [7.9, 5.2, 1.05], [-7.9, -5.2, 0.95]]) {
    const plant = new THREE.Group();
    plant.add(cyl(0.3, 0.23, 0.5, "#1f2937", 0, 0.25, 0));
    plant.add(ball(0.48, "#15803d", 0, 1.0, 0));
    plant.add(ball(0.36, "#166534", -0.3, 0.8, 0.12));
    plant.add(ball(0.34, "#22c55e", 0.3, 0.85, -0.1));
    plant.position.set(x, 0, z); plant.scale.setScalar(s);
    scene.add(plant);
  }
  // 老板办公室：玻璃隔断 + 紫色地毯
  const bossZone = box(3.8, 0.03, 3.3, "#2e1065", -6.35, 0.016, -3.85); bossZone.castShadow = false; scene.add(bossZone);
  const partition = new THREE.Mesh(new THREE.PlaneGeometry(3.8, 2.5), glassMat);
  partition.position.set(-6.35, 1.25, -2.18);
  scene.add(partition);
  scene.add(box(3.8, 0.07, 0.07, "#7c3aed", -6.35, 2.52, -2.18, { emissive: "#7c3aed", emissiveIntensity: 1.4 }));
  const bossDesk = buildDesk();
  bossDesk.group.position.set(-6.4, 0, -4.35);
  bossDesk.screenMat.emissiveIntensity = 1.0;
  scene.add(bossDesk.group);
  // 漂浮微尘（氛围粒子）
  const N = 260, pos = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) {
    pos[i * 3] = -8 + Math.random() * 16;
    pos[i * 3 + 1] = 0.3 + Math.random() * 4.2;
    pos[i * 3 + 2] = -5.5 + Math.random() * 11;
  }
  const dustGeo = new THREE.BufferGeometry();
  dustGeo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  const dust = new THREE.Points(dustGeo, new THREE.PointsMaterial({
    color: "#fde68a", size: 0.045, transparent: true, opacity: 0.55,
    blending: THREE.AdditiveBlending, depthWrite: false }));
  scene.add(dust);
  scene.userData.dust = dust;
}

export function initOffice3D(container, onSelect) {
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true });
  } catch (e) {
    return null;
  }
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.18;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  container.appendChild(renderer.domElement);
  renderer.domElement.style.cssText = "width:100%;height:100%;display:block;touch-action:none;cursor:grab";

  const scene = new THREE.Scene();
  scene.background = new THREE.Color("#0b1026");
  scene.fog = new THREE.Fog("#0b1026", 34, 60);
  const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 100);

  scene.add(new THREE.HemisphereLight("#93c5fd", "#451a03", 0.75));
  const sun = new THREE.DirectionalLight("#fde68a", 1.9);
  sun.position.set(6, 13, 8);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.left = -12; sun.shadow.camera.right = 12;
  sun.shadow.camera.top = 10; sun.shadow.camera.bottom = -10;
  scene.add(sun);
  scene.add(new THREE.AmbientLight("#c7d2fe", 0.32));
  // 暖色点光源（吊灯氛围）+ 青色轮廓光
  for (const [x, z, c, i] of [[-4.2, -0.6, "#fbbf24", 26], [0.4, -0.6, "#fbbf24", 26], [5, -0.6, "#fbbf24", 22], [-2.6, 4.2, "#fb923c", 18], [0, -4.5, "#22d3ee", 14]]) {
    const pl = new THREE.PointLight(c, i, 11, 1.9);
    pl.position.set(x, 4.1, z);
    scene.add(pl);
  }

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
    bubble.style.cssText = "position:absolute;transform:translate(-50%,-100%);background:rgba(15,23,42,.86);color:#f1f5f9;" +
      "border:1px solid rgba(148,163,184,.35);backdrop-filter:blur(4px);" +
      "border-radius:10px;padding:3px 9px;font-size:11px;font-weight:700;box-shadow:0 6px 18px rgba(0,0,0,.45);" +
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
        emp.status === "blocked" ? "#fca5a5" :
        emp.status === "done" ? "#bbf7d0" : "#ffffff");
      rec.desk.screenMat.emissiveIntensity =
        emp.status === "working" ? 1.15 : emp.status === "waiting" ? 0.22 : 0.95;
      rec.bubble.textContent = emp.bubble || "";
      rec.bubble.style.borderBottom = `3px solid ${STATUS_COLOR[emp.status] || "#94a3b8"}`;
    });
    for (const [id, rec] of employees) {
      if (!seen.has(id)) { disposeRecord(rec); employees.delete(id); }
    }
  }

  // 简单轨道视角：拖拽旋转 + 滚轮/双指缩放
  let azimuth = 0, polar = 0.92, radius = 19;
  let lastInteract = Date.now();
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
  el.addEventListener("pointerdown", e => { lastInteract = Date.now();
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
  el.addEventListener("wheel", e => { lastInteract = Date.now();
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
    if (scene.userData.dust) {
      scene.userData.dust.rotation.y = t * 0.012;
      scene.userData.dust.position.y = Math.sin(t * 0.35) * 0.12;
    }
    if (pointers.size === 0 && Date.now() - lastInteract > 6000) {
      azimuth += Math.sin(t * 0.16) * 0.00045; // 空闲时镜头缓缓呼吸
    }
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
