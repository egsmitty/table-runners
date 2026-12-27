// Every model is built here out of simple shapes: the four racers, the cat and the dining room.
import * as THREE from 'three';

const mat = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.55, ...o });
const mesh = (geo, material, x = 0, y = 0, z = 0) => {
  const m = new THREE.Mesh(geo, material);
  m.position.set(x, y, z);
  m.castShadow = m.receiveShadow = true;
  return m;
};
const lathe = (points, material) => mesh(new THREE.LatheGeometry(points.map(([x, y]) => new THREE.Vector2(x, y)), 32), material);
const tube = (points, r, material) => mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p))), 24, r, 10), material);
const ball = (r, material, x, y, z) => mesh(new THREE.SphereGeometry(r, 20, 14), material, x, y, z);
const INK = mat('#22181c', { roughness: 0.3 });
const WHITE = mat('#ffffff', { roughness: 0.25 });

export const COLORS = ['#3f7fc4', '#4f9a4a', '#d9548c', '#e5a51f'];

function face(g, y, z, gap = 0.11, size = 0.085, mouth = 1, jut = 0) {
  for (const s of [-1, 1]) {
    g.add(ball(size, WHITE, s * gap, y, z), ball(size * 0.5, INK, s * gap * 0.9, y, z + size * 0.68));
    const brow = mesh(new THREE.CapsuleGeometry(0.014, 0.09, 3, 6), INK, s * gap, y + size * 1.45, z + 0.03);
    brow.rotation.z = Math.PI / 2 + s * 0.3 * mouth;
    g.add(brow);
  }
  const smile = mesh(new THREE.TorusGeometry(0.065, 0.014, 6, 14, Math.PI), INK, 0, y - size * 1.5, z + 0.035 + jut);
  smile.rotation.z = Math.PI;
  g.add(smile);
}

const builders = [
  // Dame Dribble, a teapot
  (b) => {
    const blue = mat(COLORS[0], { roughness: 0.2 });
    const cream = mat('#fdf3df', { roughness: 0.25 });
    b.add(lathe([[0, 0], [0.2, 0], [0.32, 0.1], [0.37, 0.25], [0.32, 0.41], [0.2, 0.5], [0, 0.5]], blue));
    b.add(lathe([[0.21, 0.49], [0.2, 0.54], [0.1, 0.6], [0, 0.61]], cream), ball(0.055, cream, 0, 0.65, 0));
    b.add(tube([[0.3, 0.16, 0], [0.45, 0.2, 0], [0.48, 0.36, 0], [0.58, 0.45, 0]], 0.05, blue));
    const handle = mesh(new THREE.TorusGeometry(0.14, 0.035, 10, 20, Math.PI), cream, -0.33, 0.27, 0);
    handle.rotation.z = Math.PI / 2;
    b.add(handle);
    for (let i = 0; i < 7; i++) {
      const a = Math.PI * (0.32 + i * 0.227); // none on her nose
      b.add(ball(0.035, cream, Math.sin(a) * 0.35, 0.2 + (i % 2) * 0.12, Math.cos(a) * 0.35));
    }
    face(b, 0.32, 0.31);
  },
  // Prickly Keith, a cactus
  (b) => {
    const green = mat(COLORS[1]);
    const clay = mat('#c96f43', { roughness: 0.9 });
    b.add(lathe([[0, 0], [0.2, 0], [0.27, 0.2], [0.3, 0.2], [0.3, 0.28], [0, 0.27]], clay));
    b.add(mesh(new THREE.CapsuleGeometry(0.21, 0.36, 8, 20), green, 0, 0.55, 0));
    b.add(tube([[0.15, 0.5, 0], [0.34, 0.5, 0], [0.37, 0.7, 0]], 0.07, green), ball(0.07, green, 0.37, 0.7, 0));
    b.add(tube([[-0.15, 0.6, 0], [-0.33, 0.62, 0], [-0.35, 0.8, 0]], 0.06, green), ball(0.06, green, -0.35, 0.8, 0));
    const spine = new THREE.ConeGeometry(0.01, 0.07, 4);
    for (let i = 0; i < 46; i++) {
      const a = i * 2.4;
      if (Math.cos(a) > 0.55) continue; // not in his face
      const s = mesh(spine, WHITE, Math.sin(a) * 0.22, 0.36 + (i % 9) * 0.05, Math.cos(a) * 0.22);
      s.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(Math.sin(a), 0.2, Math.cos(a)).normalize());
      b.add(s);
    }
    const petal = mat('#ff8fb3');
    for (let i = 0; i < 6; i++) b.add(ball(0.05, petal, Math.sin(i * 1.047) * 0.07, 0.95, Math.cos(i * 1.047) * 0.07));
    b.add(ball(0.04, mat('#ffd34d'), 0, 0.98, 0));
    face(b, 0.62, 0.17, 0.09, 0.075, -1);
  },
  // Popsworth, a toaster
  (b) => {
    const pink = mat(COLORS[2], { roughness: 0.25, metalness: 0.15 });
    const steel = mat('#d8dde2', { roughness: 0.2, metalness: 0.7 });
    const shape = new THREE.Shape();
    shape.moveTo(-0.32, 0);
    shape.lineTo(0.32, 0);
    shape.lineTo(0.32, 0.32);
    shape.quadraticCurveTo(0.32, 0.46, 0.18, 0.46);
    shape.lineTo(-0.18, 0.46);
    shape.quadraticCurveTo(-0.32, 0.46, -0.32, 0.32);
    const geo = new THREE.ExtrudeGeometry(shape, { depth: 0.34, bevelSize: 0.04, bevelThickness: 0.04, bevelSegments: 4 });
    geo.translate(0, 0.04, -0.17);
    b.add(mesh(geo, pink), mesh(new THREE.BoxGeometry(0.76, 0.06, 0.46), steel, 0, 0.03, 0));
    b.add(mesh(new THREE.BoxGeometry(0.1, 0.05, 0.08), steel, 0.41, 0.33, 0));
    const toast = new THREE.Group();
    for (const z of [-0.09, 0.09]) {
      b.add(mesh(new THREE.BoxGeometry(0.46, 0.012, 0.09), INK, 0, 0.545, z));
      toast.add(mesh(new THREE.BoxGeometry(0.38, 0.3, 0.05), mat('#a8652e', { roughness: 1 }), 0, 0.5, z));
      toast.add(mesh(new THREE.BoxGeometry(0.31, 0.24, 0.056), mat('#efc583', { roughness: 1 }), 0, 0.5, z));
    }
    b.add(toast);
    b.userData.toast = toast;
    face(b, 0.32, 0.2, 0.12);
  },
  // Wattson, a lamp
  (b) => {
    const brass = mat('#b98a35', { roughness: 0.3, metalness: 0.6 });
    b.add(lathe([[0, 0], [0.25, 0], [0.24, 0.06], [0.08, 0.12], [0.045, 0.2], [0.045, 0.45], [0, 0.45]], brass));
    const shade = lathe([[0.36, 0.38], [0.2, 0.84]], mat(COLORS[3], { side: THREE.DoubleSide, emissive: '#a85f00', emissiveIntensity: 0.4 }));
    const trim = mat('#fff0c4');
    const low = mesh(new THREE.TorusGeometry(0.36, 0.02, 8, 32), trim, 0, 0.38, 0);
    const high = mesh(new THREE.TorusGeometry(0.2, 0.02, 8, 32), trim, 0, 0.84, 0);
    low.rotation.x = high.rotation.x = Math.PI / 2;
    b.add(shade, low, high, ball(0.12, mat('#fff7d0', { emissive: '#ffe08a', emissiveIntensity: 1.4 }), 0, 0.5, 0));
    b.add(tube([[0, 0.04, -0.2], [0.05, 0.02, -0.4], [-0.1, 0.02, -0.55], [0.02, 0.05, -0.7]], 0.018, INK), mesh(new THREE.BoxGeometry(0.08, 0.06, 0.1), INK, 0.02, 0.05, -0.74));
    face(b, 0.63, 0.275, 0.1, 0.085, 1, 0.055);
  },
];

export function buildRacer(i) {
  const root = new THREE.Group(); // position and heading
  const pose = new THREE.Group(); // toppling
  const body = new THREE.Group(); // bobbing
  const skin = mat('#3a2a2e');
  const shoe = mat(COLORS[i], { roughness: 0.4 });
  const legs = [-1, 1].map((s) => {
    const leg = new THREE.Group();
    leg.position.set(s * 0.12, 0.26, 0);
    leg.add(mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.22, 8), skin, 0, -0.11, 0));
    const foot = ball(0.075, shoe, 0, -0.21, 0.04);
    foot.scale.set(0.9, 0.65, 1.4);
    leg.add(foot);
    pose.add(leg);
    return leg;
  });
  body.position.y = 0.24;
  builders[i](body);
  pose.add(body);
  root.add(pose);
  return Object.assign(root, { pose, body, legs, index: i });
}

export function buildCat() {
  const cat = new THREE.Group();
  const fur = mat('#8d8f9c', { roughness: 1 });
  const pale = mat('#e9e6ea', { roughness: 1 });
  const body = ball(1.3, fur, 0, 0, 0);
  body.scale.set(1, 1.35, 0.95);
  const head = new THREE.Group();
  head.position.set(-0.35, 1.9, 0);
  head.add(ball(0.85, fur, 0, 0, 0));
  for (const s of [-1, 1]) {
    const ear = mesh(new THREE.ConeGeometry(0.28, 0.55, 4), fur, 0, 0.8, s * 0.5);
    ear.rotation.x = s * 0.3;
    const eye = ball(0.17, mat('#d6f04e', { roughness: 0.1, emissive: '#6f8a00', emissiveIntensity: 0.4 }), -0.72, 0.15, s * 0.34);
    const slit = ball(0.09, INK, -0.86, 0.15, s * 0.35);
    slit.scale.set(0.6, 1.5, 0.45);
    head.add(ear, eye, slit, ball(0.2, pale, -0.75, -0.25, s * 0.15));
    for (const n of [-1, 0, 1]) head.add(tube([[-0.85, -0.25, s * 0.25], [-0.9, -0.22 + n * 0.1, s * 0.8], [-0.8, -0.25 + n * 0.2, s * 1.25]], 0.012, WHITE));
  }
  head.add(ball(0.07, mat('#e88a9a'), -0.95, -0.1, 0));
  const paw = new THREE.Group();
  paw.add(tube([[0, 0.3, 0], [-0.8, 0.7, 0], [-1.6, 0.2, 0]], 0.26, fur), ball(0.36, pale, -1.7, 0.12, 0));
  const tail = tube([[0.9, -0.8, 0], [1.9, -0.2, 0.2], [1.8, 1, 0.3], [2.3, 1.7, 0.1]], 0.2, fur);
  cat.add(body, head, paw, tail);
  return Object.assign(cat, { paw, head, tail });
}

function canvasTexture(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d'));
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

const wood = (base, line, planks) => canvasTexture(512, 512, (c) => {
  c.fillStyle = base;
  c.fillRect(0, 0, 512, 512);
  c.strokeStyle = line;
  for (let i = 0; i < 90; i++) {
    c.globalAlpha = 0.07 + Math.random() * 0.13;
    c.lineWidth = 1 + Math.random() * 3;
    const x = Math.random() * 512;
    c.beginPath();
    c.moveTo(x, 0);
    c.bezierCurveTo(x + 14, 170, x - 14, 340, x, 512);
    c.stroke();
  }
  c.globalAlpha = 0.6;
  c.lineWidth = 3;
  for (let i = 0; i <= planks; i++) c.strokeRect((i * 512) / planks, -5, 512 / planks, 522);
});

export const FLOOR = -3.6;

export function buildRoom(length) {
  const room = new THREE.Group();
  const deep = length + 3.4;
  const mid = -(length / 2) - 0.2;
  const oak = mat('#ffffff', { map: wood('#9a5f35', '#4d2a14', 1), roughness: 0.45 });
  const dark = mat('#5a3420', { roughness: 0.6 });
  room.add(mesh(new THREE.BoxGeometry(6.3, 0.3, deep), oak, 0, -0.16, mid), mesh(new THREE.BoxGeometry(5.4, 0.4, deep - 0.9), dark, 0, -0.5, mid));
  for (const x of [-2.4, 2.4]) for (const z of [mid - deep / 2 + 0.7, mid + deep / 2 - 0.7]) {
    const leg = lathe([[0.12, 0], [0.2, 0.3], [0.13, 0.6], [0.24, 1.6], [0.15, 2.4], [0.26, 3.1]], dark);
    leg.position.set(x, FLOOR, z);
    room.add(leg);
  }
  // The table runner, with a stitched grid and a finish line.
  const cloth = canvasTexture(768, 128 * (length + 2), (c) => {
    const h = 128 * (length + 2);
    c.fillStyle = '#f6ead2';
    c.fillRect(0, 0, 768, h);
    for (let lane = 0; lane < 6; lane++) for (let y = 0; y < length + 2; y++) {
      if ((lane + y) % 2) {
        c.fillStyle = lane === 0 || lane === 5 ? '#e9b9a4' : '#d5dfc6';
        c.fillRect(lane * 128, y * 128, 128, 128);
      }
    }
    c.strokeStyle = '#b4533c';
    c.lineWidth = 5;
    c.setLineDash([16, 12]);
    for (let lane = 1; lane < 6; lane++) {
      c.beginPath();
      c.moveTo(lane * 128, 0);
      c.lineTo(lane * 128, h);
      c.stroke();
    }
    c.setLineDash([]);
    c.lineWidth = 16;
    c.strokeRect(8, 8, 752, h - 16);
    // Row `length` starts at the finish line. Texture top is the far end of the race.
    for (let i = 0; i < 24; i++) for (let j = 0; j < 2; j++) {
      c.fillStyle = (i + j) % 2 ? '#2b2024' : '#ffffff';
      c.fillRect(i * 32, 256 - 32 + j * 32, 32, 32);
    }
  });
  const runner = mesh(new THREE.PlaneGeometry(6, length + 2), mat('#ffffff', { map: cloth, roughness: 1 }), 0, 0.004, -(length + 1) / 2);
  runner.rotation.x = -Math.PI / 2;
  runner.castShadow = false;
  room.add(runner);

  const floorMap = wood('#7d5a45', '#38231a', 6);
  floorMap.wrapS = floorMap.wrapT = THREE.RepeatWrapping;
  floorMap.repeat.set(4, 4);
  const floor = mesh(new THREE.PlaneGeometry(50, 50), mat('#ffffff', { map: floorMap, roughness: 0.8 }), 0, FLOOR, mid);
  floor.rotation.x = -Math.PI / 2;
  const rug = mesh(new THREE.CylinderGeometry(9.5, 9.5, 0.05, 48), mat('#7c3546', { roughness: 1 }), 0, FLOOR + 0.03, mid);
  rug.scale.z = 1.25;
  room.add(floor, rug);

  const paper = canvasTexture(256, 256, (c) => {
    c.fillStyle = '#2f5d5a';
    c.fillRect(0, 0, 256, 256);
    c.fillStyle = '#3a6e69';
    for (let i = 0; i < 4; i++) c.fillRect(i * 64, 0, 28, 256);
    c.fillStyle = '#d9b56a';
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
      c.beginPath();
      c.arc(i * 64 + 46, j * 64 + (i % 2) * 32 + 16, 4, 0, 7);
      c.fill();
    }
  });
  paper.wrapS = paper.wrapT = THREE.RepeatWrapping;
  paper.repeat.set(9, 4);
  const wallMat = mat('#ffffff', { map: paper, roughness: 1 });
  const wall = (w, x, z, turn) => {
    const g = new THREE.Group();
    g.add(mesh(new THREE.PlaneGeometry(w, 16), wallMat, 0, 4.4, 0), mesh(new THREE.BoxGeometry(w, 2.4, 0.2), mat('#e9dcc3'), 0, FLOOR + 1.2, 0));
    g.position.set(x, 0, z);
    g.rotation.y = turn;
    room.add(g);
    return g;
  };
  const back = wall(40, 0, 10, Math.PI);
  const windowSide = wall(40, 13, mid, -Math.PI / 2);
  const fireSide = wall(40, -13, mid, Math.PI / 2);
  wall(40, 0, -26, 0);

  const cream = mat('#f4ead6');
  const pane = new THREE.MeshBasicMaterial({ map: canvasTexture(256, 256, (c) => {
    const sky = c.createLinearGradient(0, 0, 0, 256);
    sky.addColorStop(0, '#2b3f7c');
    sky.addColorStop(0.7, '#e88d6b');
    sky.addColorStop(1, '#f8cf8a');
    c.fillStyle = sky;
    c.fillRect(0, 0, 256, 256);
    c.fillStyle = '#2a4634';
    for (let i = 0; i < 9; i++) {
      c.beginPath();
      c.arc(i * 34, 256, 26 + (i % 3) * 12, 0, 7);
      c.fill();
    }
  }) });
  for (const x of [-4, 4]) {
    windowSide.add(new THREE.Mesh(new THREE.PlaneGeometry(4, 5), pane).translateX(x).translateY(3).translateZ(0.12));
    for (const [w, h, dx, dy] of [[4.5, 0.3, 0, 2.6], [4.5, 0.3, 0, -2.6], [0.3, 5, 2.1, 0], [0.3, 5, -2.1, 0], [0.12, 5, 0, 0], [4, 0.12, 0, 0]]) {
      windowSide.add(mesh(new THREE.BoxGeometry(w, h, 0.25), cream, x + dx, 3 + dy, 0.15));
    }
  }
  const brick = mat('#a5533f', { roughness: 1 });
  fireSide.add(mesh(new THREE.BoxGeometry(6, 5, 1.4), brick, 0, FLOOR + 2.5, 0.6), mesh(new THREE.BoxGeometry(6.8, 0.4, 2), dark, 0, FLOOR + 5.1, 0.8));
  fireSide.add(mesh(new THREE.BoxGeometry(3, 2.8, 0.1), mat('#1b1213'), 0, FLOOR + 1.5, 1.33));
  const flames = [0, 1, 2].map((i) => {
    const f = new THREE.Mesh(new THREE.ConeGeometry(0.5, 1.5, 8), new THREE.MeshBasicMaterial({ color: ['#ff7a1f', '#ffc83d', '#ff5a1f'][i] }));
    f.position.set((i - 1) * 0.7, FLOOR + 1, 1.7);
    fireSide.add(f);
    return f;
  });
  // Family portraits: past champions.
  [-7, 0, 7].forEach((x, i) => {
    back.add(mesh(new THREE.BoxGeometry(2.6, 3.2, 0.2), mat('#b98a35', { metalness: 0.4 }), x, 4, 0.12), mesh(new THREE.BoxGeometry(2.1, 2.7, 0.1), mat('#40303a'), x, 4, 0.22));
    const p = buildRacer([1, 0, 2][i]);
    p.scale.set(1.7, 1.7, 0.25);
    p.position.set(x, 2.8, 0.3);
    back.add(p);
  });
  // Chairs
  for (const s of [-1, 1]) for (let i = 0; i < 3; i++) {
    const chair = new THREE.Group();
    chair.add(mesh(new THREE.BoxGeometry(1.7, 0.2, 1.7), mat('#b4533c', { roughness: 0.9 }), 0, 1.7, 0));
    for (const x of [-0.7, 0.7]) for (const z of [-0.7, 0.7]) chair.add(mesh(new THREE.CylinderGeometry(0.08, 0.06, 1.7, 8), dark, x, 0.85, z));
    for (const z of [-0.6, -0.2, 0.2, 0.6]) chair.add(mesh(new THREE.CylinderGeometry(0.06, 0.06, 1.5, 8), dark, 0.75, 2.5, z));
    chair.add(mesh(new THREE.BoxGeometry(0.2, 0.4, 1.7), dark, 0.75, 3.2, 0));
    chair.position.set(s * 5.8, FLOOR, -0.8 - i * 3.6);
    chair.rotation.y = s > 0 ? 0 : Math.PI;
    room.add(chair);
  }
  // Candles at the start
  for (const x of [-2.4, 2.4]) {
    const stick = lathe([[0.28, 0], [0.26, 0.06], [0.06, 0.14], [0.05, 0.6], [0.13, 0.7], [0.1, 0.74]], mat('#c79a45', { metalness: 0.6, roughness: 0.3 }));
    const candle = mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.6, 12), cream, 0, 1, 0);
    const flame = new THREE.Mesh(new THREE.SphereGeometry(0.07, 10, 10), new THREE.MeshBasicMaterial({ color: '#ffd76a' }));
    flame.position.y = 1.4;
    flame.scale.y = 1.8;
    stick.add(candle, flame);
    stick.position.set(x, 0, 1.05);
    room.add(stick);
    flames.push(flame);
  }
  return { room, flames };
}

export function buildGravy() {
  const g = new THREE.Group();
  const brown = mat('#7a4317', { roughness: 0.08 });
  for (const [x, z, r] of [[0, 0, 0.36], [0.24, 0.16, 0.18], [-0.25, 0.12, 0.2], [0.05, -0.27, 0.16]]) {
    const p = mesh(new THREE.CylinderGeometry(r, r, 0.03, 24), brown, x, 0.015, z);
    p.castShadow = false;
    g.add(p);
  }
  return g;
}
