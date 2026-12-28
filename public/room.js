// The dining room: table, cloth, windows, fire, a crowd of cutlery, and three very different evenings.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { BACK, LANES, LENGTH } from './shared.js';
import { CAST } from './shared.js';

export const FLOOR = -3.6;
export const PODIUM_Z = -LENGTH - 1.55;
const MID = -5.7;
const mat = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.6, ...o });
const mesh = (geo, material, x = 0, y = 0, z = 0) => {
  const m = new THREE.Mesh(geo, material);
  m.position.set(x, y, z);
  m.castShadow = m.receiveShadow = true;
  return m;
};
// Lamps and flames are brighter than white, which is what makes them glow.
const glow = (hex, power = 3, o = {}) => {
  const m = new THREE.MeshBasicMaterial({ color: hex, ...o });
  m.color.multiplyScalar(power);
  return m;
};
const lathe = (pts, seg = 28) => new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), seg);

function paint(w, h, draw, repeat) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  if (repeat) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(...repeat);
  }
  return t;
}
const wood = (base, line, planks, repeat) => paint(512, 512, (c) => {
  c.fillStyle = base;
  c.fillRect(0, 0, 512, 512);
  c.strokeStyle = line;
  for (let i = 0; i < 130; i++) {
    c.globalAlpha = 0.05 + Math.random() * 0.13;
    c.lineWidth = 1 + Math.random() * 3;
    const x = Math.random() * 512;
    c.beginPath();
    c.moveTo(x, 0);
    c.bezierCurveTo(x + 18, 170, x - 18, 340, x, 512);
    c.stroke();
  }
  c.globalAlpha = 0.6;
  c.lineWidth = 3;
  for (let i = 0; planks && i <= planks; i++) c.strokeRect((i * 512) / planks, -5, 512 / planks, 522);
}, repeat);

const THEMES = [
  { hemi: 0.85, sky: '#ffe9cf', ground: '#7a4a36', sun: 2.5, sunColor: '#ffc98a', fire: 40, fog: '#2a4742', env: 0.5, disco: 0, rain: 0, bloom: 0.28 },
  { hemi: 0.42, sky: '#8fb0e8', ground: '#2c2440', sun: 1.1, sunColor: '#9fc0ff', fire: 130, fog: '#141d2c', env: 0.26, disco: 0, rain: 1, bloom: 0.45 },
  { hemi: 0.26, sky: '#b79bff', ground: '#40205c', sun: 0.38, sunColor: '#e3c8ff', fire: 30, fog: '#170d2b', env: 0.24, disco: 1, rain: 0, bloom: 0.62 },
];

export function buildRoom(scene) {
  const room = new THREE.Group();
  const table = new THREE.Group(); // everything that shakes when the table is hit
  scene.add(room, table);
  const ticks = [];
  const deep = LENGTH + 4.4 + BACK;
  const middle = MID + BACK / 2; // of the table
  const walnut = mat('#4a2818', { roughness: 0.45 });
  const brass = mat('#d9a441', { roughness: 0.25, metalness: 1 });
  const cream = mat('#f6ead2');

  /* Table */
  table.add(mesh(new RoundedBoxGeometry(6.5, 0.34, deep, 4, 0.1), mat('#ffffff', { map: wood('#a5643a', '#4d2a14', 0), roughness: 0.32 }), 0, -0.2, middle), mesh(new THREE.BoxGeometry(5.6, 0.45, deep - 0.9), walnut, 0, -0.55, middle));
  const legGeo = lathe([[0.12, 0], [0.24, 0.12], [0.2, 0.35], [0.12, 0.6], [0.26, 1.5], [0.3, 1.8], [0.14, 2.3], [0.2, 2.5], [0.28, 3.1]]);
  for (const x of [-2.5, 2.5]) for (const z of [middle - deep / 2 + 0.7, middle + deep / 2 - 0.7]) room.add(mesh(legGeo, walnut, x, FLOOR, z));

  /* The cloth is a real grid of points, so it can ripple. */
  const rows = LENGTH + 1 + BACK;
  const px = 128;
  const clothMap = paint(LANES * px, rows * px, (c, w, h) => {
    c.fillStyle = '#f2d7a6';
    c.fillRect(0, 0, w, h);
    for (let lane = 0; lane < LANES; lane++) for (let y = 0; y < rows; y++) {
      const x = lane * px;
      const top = h - (y + 1) * px;
      const edge = lane === 0 || lane === LANES - 1;
      if ((lane + y) % 2) {
        c.fillStyle = edge ? '#e6775a' : '#86bfa6';
        c.fillRect(x, top, px, px);
      }
      c.strokeStyle = edge ? '#b8442c' : '#4f8f78';
      c.globalAlpha = 0.45;
      c.lineWidth = 3;
      for (let k = 0; k < 4; k++) {
        c.beginPath();
        c.ellipse(x + px / 2 + Math.cos(k * 1.57) * 17, top + px / 2 + Math.sin(k * 1.57) * 17, 15, 7, k * 1.57, 0, 7);
        c.stroke();
      }
      c.globalAlpha = 1;
    }
    c.strokeStyle = '#c2482f';
    c.lineWidth = 4;
    c.setLineDash([14, 11]);
    for (let lane = 1; lane < LANES; lane++) c.strokeRect(lane * px, -10, 0, h + 20);
    c.setLineDash([]);
    const line = h - BACK * px; // everything below it is behind the start
    c.fillStyle = '#5a1f1f';
    c.globalAlpha = 0.3;
    c.fillRect(0, line, w, h - line);
    c.globalAlpha = 1;
    c.fillStyle = '#ffffff';
    c.fillRect(0, line - 7, w, 14);
    c.strokeStyle = '#c2482f';
    c.lineWidth = 14;
    c.strokeRect(7, 7, w - 14, h - 14);
    for (let i = 0; i < LANES * 4; i++) for (let j = 0; j < 2; j++) {
      c.fillStyle = (i + j) % 2 ? '#1f171b' : '#ffffff';
      c.fillRect(i * 32, px - 32 + j * 32, 32, 32);
    }
    c.font = 'bold 76px Georgia';
    c.textAlign = 'center';
    c.fillStyle = '#c2482f';
    c.save();
    c.translate(w / 2, 62);
    c.rotate(Math.PI);
    c.fillText('F I N I S H', 0, 26);
    c.restore();
    c.save();
    c.translate(w / 2, line + px);
    c.rotate(Math.PI);
    c.fillStyle = '#fff6df';
    c.fillText('S T A R T', 0, 26);
    c.restore();
  });
  const clothGeo = new THREE.PlaneGeometry(LANES, rows, LANES * 4, rows * 4).rotateX(-Math.PI / 2);
  const cloth = mesh(clothGeo, mat('#ffffff', { map: clothMap, roughness: 0.95 }), 0, 0, 0.5 + BACK - rows / 2);
  cloth.castShadow = false;
  table.add(cloth);
  const flat = clothGeo.attributes.position.array.slice();
  const waves = [];
  const height = (x, z) => waves.reduce((y, w) => {
    const d = Math.hypot(x - w.x, (z - w.z) * w.squish) - w.r;
    return y + w.power * Math.exp(-d * d * 1.6) * w.life;
  }, 0);
  ticks.push((_now, dt) => {
    if (!waves.length && !cloth.userData.wavy) return;
    for (let i = waves.length - 1; i >= 0; i--) {
      const w = waves[i];
      w.r += w.speed * dt;
      w.life -= dt * w.fade;
      if (w.life <= 0) waves.splice(i, 1);
    }
    cloth.userData.wavy = waves.length > 0;
    const p = clothGeo.attributes.position;
    for (let i = 0; i < p.count; i++) p.setY(i, 0.012 + height(flat[i * 3], flat[i * 3 + 2] + cloth.position.z));
    p.needsUpdate = true;
    clothGeo.computeVertexNormals();
  });
  cloth.position.y = 0.012;

  /* Glowing dance floor for the last race */
  const tileMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
  const tiles = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.9, 0.9).rotateX(-Math.PI / 2), tileMat, LANES * LENGTH);
  const dummy = new THREE.Object3D();
  const color = new THREE.Color();
  for (let i = 0; i < tiles.count; i++) {
    dummy.position.set((i % LANES) - 2.5, 0.045, -Math.floor(i / LANES));
    dummy.updateMatrix();
    tiles.setMatrixAt(i, dummy.matrix);
    tiles.setColorAt(i, color.set('#fff'));
  }
  table.add(tiles);

  /* A cake for everybody, 1st to 4th */
  const cake = new THREE.Group();
  const icing = mat('#ffe3ec', { roughness: 0.4 });
  const sponge = [mat('#ff9dbb', { roughness: 0.5 }), mat('#fff3d6', { roughness: 0.5 }), mat('#a4dfd0', { roughness: 0.5 }), mat('#c9b6f2', { roughness: 0.5 })];
  const steps = [[0.8, 0.95], [2.4, 0.67], [-0.8, 0.45], [-2.4, 0.28]];
  steps.forEach(([x, h], i) => {
    const size = Math.min(0.42, h * 0.72);
    const number = new THREE.Mesh(new THREE.PlaneGeometry(size, size), new THREE.MeshBasicMaterial({ transparent: true, map: paint(128, 128, (c) => {
      c.fillStyle = '#7a2340';
      c.beginPath();
      c.arc(64, 64, 62, 0, 7);
      c.fill();
      c.fillStyle = '#fff6df';
      c.font = '900 92px Georgia, serif';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText(i + 1, 64, 68);
    }) }));
    number.position.set(x, h * 0.44, -0.86);
    number.rotation.y = Math.PI;
    cake.add(number);
    cake.add(mesh(new THREE.CylinderGeometry(0.76, 0.8, h, 40), sponge[i], x, h / 2, 0), mesh(new THREE.CylinderGeometry(0.8, 0.79, 0.09, 40), icing, x, h, 0));
    for (let k = 0; k < 18; k++) {
      const a = (k / 18) * Math.PI * 2;
      cake.add(mesh(new THREE.SphereGeometry(0.085, 10, 8), icing, x + Math.cos(a) * 0.76, h + 0.01, Math.sin(a) * 0.76), mesh(new THREE.CapsuleGeometry(0.05, 0.06 + (k % 3) * 0.06, 4, 8), icing, x + Math.cos(a) * 0.79, h - 0.1, Math.sin(a) * 0.79));
    }
  });
  cake.position.z = PODIUM_Z;
  table.add(cake);

  /* Walls, floor, windows */
  const floor = mesh(new THREE.PlaneGeometry(60, 60).rotateX(-Math.PI / 2), mat('#ffffff', { map: wood('#7d5540', '#2c1a13', 6, [5, 5]), roughness: 0.5 }), 0, FLOOR, MID);
  const rug = mesh(new THREE.CylinderGeometry(9, 9, 0.06, 64), mat('#ffffff', { map: paint(512, 512, (c) => {
    ['#5e1f35', '#8c2f45', '#d9a441', '#6e2440', '#8c2f45', '#e9c27a', '#5e1f35'].forEach((k, i) => {
      c.fillStyle = k;
      c.beginPath();
      c.arc(256, 256, 256 - i * 32, 0, 7);
      c.fill();
    });
  }), roughness: 1 }), 0, FLOOR + 0.03, MID);
  rug.scale.z = 1.3;
  room.add(floor, rug);
  const paper = mat('#ffffff', { roughness: 0.95, map: paint(256, 256, (c) => {
    c.fillStyle = '#1f5a58';
    c.fillRect(0, 0, 256, 256);
    c.strokeStyle = '#2f7a72';
    c.lineWidth = 7;
    for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) {
      const x = i * 128 + 64;
      const y = j * 128 + 64;
      for (let k = 0; k < 3; k++) {
        c.beginPath();
        c.arc(x, y + 30, 20 + k * 17, Math.PI, 0);
        c.stroke();
      }
      c.fillStyle = '#e0b45c';
      c.beginPath();
      c.arc(x, y + 26, 7, 0, 7);
      c.fill();
    }
  }, [10, 5]) });
  const wall = (x, z, turn) => {
    const g = new THREE.Group();
    g.add(mesh(new THREE.PlaneGeometry(44, 20), paper, 0, 6.4, 0), mesh(new THREE.BoxGeometry(44, 2.6, 0.2), mat('#efe0c4'), 0, FLOOR + 1.3, 0), mesh(new THREE.BoxGeometry(44, 0.16, 0.36), brass, 0, FLOOR + 2.66, 0));
    g.position.set(x, 0, z);
    g.rotation.y = turn;
    room.add(g);
    return g;
  };
  const back = wall(0, 11, Math.PI);
  const windows = wall(13, MID, -Math.PI / 2);
  const hearth = wall(-13, MID, Math.PI / 2);
  wall(0, -27, 0);
  const sky = (top, mid, low, hill, extra) => paint(256, 320, (c) => {
    const g = c.createLinearGradient(0, 0, 0, 320);
    g.addColorStop(0, top);
    g.addColorStop(0.6, mid);
    g.addColorStop(1, low);
    c.fillStyle = g;
    c.fillRect(0, 0, 256, 320);
    extra?.(c);
    c.fillStyle = hill;
    for (let i = 0; i < 9; i++) {
      c.beginPath();
      c.arc(i * 34, 322, 28 + (i % 3) * 14, 0, 7);
      c.fill();
    }
  });
  const stars = (c) => {
    c.fillStyle = '#fff';
    for (let i = 0; i < 60; i++) c.fillRect(Math.random() * 256, Math.random() * 210, 1.6, 1.6);
    c.beginPath();
    c.arc(190, 60, 24, 0, 7);
    c.fill();
  };
  const skies = [sky('#35519a', '#ff9d6b', '#ffe09a', '#2c4a3a'), sky('#0c1220', '#26344c', '#3c4a60', '#0e1a18'), sky('#120a34', '#3b1a6b', '#a23c9a', '#0d0a1e', stars)];
  const pane = new THREE.MeshBasicMaterial({ map: skies[0] });
  const drape = mat('#a8323f', { roughness: 0.9, side: THREE.DoubleSide });
  for (const x of [-5.5, 0, 5.5]) {
    windows.add(new THREE.Mesh(new THREE.PlaneGeometry(3.4, 6), pane).translateX(x).translateY(3.4).translateZ(0.12));
    for (const [w, h, dx, dy] of [[3.9, 0.3, 0, 3.1], [3.9, 0.3, 0, -3.1], [0.3, 6, 1.8, 0], [0.3, 6, -1.8, 0], [0.1, 6, 0, 0], [3.4, 0.1, 0, 0.8]]) windows.add(mesh(new THREE.BoxGeometry(w, h, 0.25), cream, x + dx, 3.4 + dy, 0.18));
    for (const s of [-1, 1]) {
      const geo = new THREE.PlaneGeometry(1.2, 7, 24, 1);
      const p = geo.attributes.position;
      for (let i = 0; i < p.count; i++) p.setZ(i, Math.sin(p.getX(i) * 16) * 0.12);
      geo.computeVertexNormals();
      windows.add(mesh(geo, drape, x + s * 2.2, 3.4, 0.5));
    }
  }
  // Rain, seen through the glass
  const rainMat = new THREE.LineBasicMaterial({ color: '#b8d4ff', transparent: true, opacity: 0 });
  const rainPos = new Float32Array(160 * 6);
  const rain = new THREE.LineSegments(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(rainPos, 3)), rainMat);
  const drops = Array.from({ length: 160 }, (_, i) => ({ x: [-5.5, 0, 5.5][i % 3] + (Math.random() - 0.5) * 3.3, y: Math.random() * 6, v: 9 + Math.random() * 6 }));
  windows.add(rain);

  /* Fireplace */
  hearth.add(mesh(new RoundedBoxGeometry(6, 5.4, 1.5, 3, 0.1), mat('#9b4a38', { roughness: 0.95 }), 0, FLOOR + 2.7, 0.6), mesh(new RoundedBoxGeometry(7, 0.4, 2.1, 3, 0.1), walnut, 0, FLOOR + 5.5, 0.8), mesh(new THREE.BoxGeometry(3.4, 3, 0.1), mat('#120b0b'), 0, FLOOR + 1.6, 1.37));
  const flames = Array.from({ length: 7 }, (_, i) => {
    const f = new THREE.Mesh(new THREE.ConeGeometry(0.42 - Math.abs(i - 3) * 0.05, 1.7 - Math.abs(i - 3) * 0.25, 9), glow(['#ff5a1f', '#ff8a2a', '#ffc83d'][i % 3], 2.6, { transparent: true, opacity: 0.9 }));
    f.position.set((i - 3) * 0.36, FLOOR + 0.95, 1.65 + (i % 2) * 0.18);
    hearth.add(f);
    return f;
  });
  const fire = new THREE.PointLight('#ff8a3c', 60, 26);
  fire.position.set(-9.6, -1.2, MID);

  /* Portraits of past champions, filled in later with real pictures */
  const frames = [-7.5, -2.5, 2.5, 7.5].map((x) => {
    const art = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.8 });
    back.add(mesh(new RoundedBoxGeometry(3, 3.6, 0.24, 3, 0.08), brass, x, 4.4, 0.14), mesh(new THREE.PlaneGeometry(2.4, 3), art, x, 4.4, 0.28));
    return art;
  });

  /* Chandelier */
  const chandelier = new THREE.Group();
  chandelier.position.set(0, 9, MID);
  chandelier.add(mesh(new THREE.CylinderGeometry(0.03, 0.03, 3.4, 8), brass, 0, -1.7, 0));
  for (const [r, y, n] of [[1.7, -3.4, 10], [0.95, -2.8, 6]]) {
    const hoop = mesh(new THREE.TorusGeometry(r, 0.05, 8, 48), brass, 0, y, 0);
    hoop.rotation.x = Math.PI / 2;
    chandelier.add(hoop);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.09, 10, 10), glow('#ffe6a8', 3.2));
      bulb.scale.y = 1.6;
      bulb.position.set(Math.cos(a) * r, y + 0.33, Math.sin(a) * r);
      chandelier.add(bulb, mesh(new THREE.CylinderGeometry(0.045, 0.06, 0.24, 8), cream, Math.cos(a) * r, y + 0.12, Math.sin(a) * r), mesh(new THREE.OctahedronGeometry(0.08), mat('#dff4ff', { roughness: 0.05, metalness: 0.2 }), Math.cos(a) * r, y - 0.18, Math.sin(a) * r));
    }
  }
  room.add(chandelier);
  const swing = { a: 0, v: 0 };

  /* Mirror ball and beams */
  const ball = new THREE.Group();
  ball.add(new THREE.Mesh(new THREE.IcosahedronGeometry(0.85, 4), mat('#e8ecff', { roughness: 0.08, metalness: 1, flatShading: true, envMapIntensity: 1.6 })), mesh(new THREE.CylinderGeometry(0.02, 0.02, 7, 6), brass, 0, 4.3, 0));
  ball.position.set(0, 13, MID - 1);
  room.add(ball);
  const beamGeo = new THREE.ConeGeometry(1.5, 11, 28, 1, true).translate(0, -5.5, 0);
  const beams = ['#ff3d8b', '#38d6ff', '#ffe14d', '#8a5cff', '#4dff9d', '#ff8a3d'].map((k, i) => {
    const b = new THREE.Mesh(beamGeo, new THREE.MeshBasicMaterial({ color: k, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    b.position.set(i % 2 ? 4.5 : -4.5, 9, 1 - Math.floor(i / 2) * 5.5);
    room.add(b);
    return b;
  });
  const spots = ['#ff3d8b', '#38d6ff'].map((k, i) => {
    const l = new THREE.SpotLight(k, 0, 24, 0.42, 0.7, 1.2);
    l.position.set(i ? 5 : -5, 9, MID);
    room.add(l, l.target);
    return l;
  });

  /* The crowd: spoons, forks and knives on two sideboards, with eyes and little flags */
  for (const s of [-1, 1]) {
    room.add(mesh(new RoundedBoxGeometry(2.3, 0.22, 13.4, 3, 0.06), walnut, s * 6.7, -1.15, MID), mesh(new THREE.BoxGeometry(2, 2.3, 13), mat('#6b3a24'), s * 6.7, -2.4, MID));
    for (let i = 0; i < 6; i++) room.add(mesh(new RoundedBoxGeometry(0.06, 1.5, 1.8, 2, 0.02), mat('#7d4630'), s * 5.69, -2.3, MID - 5.3 + i * 2.12), mesh(new THREE.SphereGeometry(0.08, 10, 8), brass, s * 5.6, -2.1, MID - 5.3 + i * 2.12));
  }
  const handle = new THREE.CapsuleGeometry(0.045, 0.5, 4, 8).translate(0, 0.3, 0);
  const plain = (g) => (g.index ? g.toNonIndexed() : g);
  const kinds = [
    mergeGeometries([handle, new THREE.SphereGeometry(0.17, 16, 12).scale(1, 1.35, 0.4).translate(0, 0.76, 0)].map(plain)),
    mergeGeometries([handle, new THREE.BoxGeometry(0.3, 0.2, 0.06).translate(0, 0.66, 0), ...[-0.12, -0.04, 0.04, 0.12].map((x) => new THREE.CapsuleGeometry(0.022, 0.26, 3, 6).translate(x, 0.88, 0))].map(plain)),
    mergeGeometries([handle, new THREE.CapsuleGeometry(0.1, 0.42, 4, 12).scale(1, 1, 0.35).translate(0, 0.84, 0)].map(plain)),
  ];
  const COUNT = 108;
  const metal = mat('#e6ebf0', { roughness: 0.18, metalness: 0.95 });
  const bodies = kinds.map((g) => new THREE.InstancedMesh(g, metal, COUNT / 3));
  const eyes = new THREE.InstancedMesh(new THREE.SphereGeometry(0.055, 10, 8), mat('#ffffff', { roughness: 0.2 }), COUNT * 2);
  const pupils = new THREE.InstancedMesh(new THREE.SphereGeometry(0.029, 8, 6), mat('#1b1216', { roughness: 0.2 }), COUNT * 2);
  const flags = new THREE.InstancedMesh(mergeGeometries([plain(new THREE.BoxGeometry(0.015, 0.42, 0.015)), plain(new THREE.BoxGeometry(0.22, 0.14, 0.008).translate(0.11, 0.14, 0))]), mat('#ffffff'), COUNT);
  const fans = Array.from({ length: COUNT }, (_, i) => {
    const s = i % 2 ? 1 : -1;
    const row = Math.floor(i / 2) % 3;
    const col = Math.floor(i / 6);
    flags.setColorAt(i, color.set(CAST[Math.floor(Math.random() * CAST.length)].color));
    return { s, kind: Math.floor(i / 2 + col) % 3, x: s * (6 + row * 0.62), y: -1.04 + row * 0.14, z: MID + 6 - col * 0.7 - row * 0.2 + Math.random() * 0.15, t: Math.random() * 6, beat: 6 + Math.random() * 3, size: 0.95 + Math.random() * 0.3 };
  });
  for (const m of [...bodies, eyes, pupils, flags]) {
    m.frustumCulled = false;
    room.add(m);
  }
  const place = new THREE.Matrix4();
  const crowd = { mood: 0.25, focus: new THREE.Vector3(0, 0, -3), duck: 0 };
  let skip = 0;
  ticks.push((now, dt, beat, quality) => {
    crowd.mood += (0.25 - crowd.mood) * dt * 0.5;
    crowd.duck = Math.max(0, crowd.duck - dt);
    if (quality === 0 && skip++ % 3) return;
    const used = [0, 0, 0];
    const offset = new THREE.Matrix4();
    fans.forEach((f, i) => {
      const jump = Math.max(0, Math.sin((now / 1000) * f.beat + f.t)) * crowd.mood * 0.55;
      const ducking = f.s > 0 && crowd.duck > 0 ? 0.55 : 1;
      dummy.position.set(f.x, f.y + jump, f.z);
      dummy.rotation.set(0, Math.atan2(crowd.focus.x - f.x, crowd.focus.z - f.z), Math.sin((now / 1000) * f.beat * 0.5 + f.t) * (0.08 + crowd.mood * 0.2));
      dummy.scale.set(f.size, f.size * ducking * (1 + jump * 0.3), f.size);
      dummy.updateMatrix();
      place.copy(dummy.matrix);
      bodies[f.kind].setMatrixAt(used[f.kind]++ % (COUNT / 3), place);
      for (const e of [0, 1]) {
        eyes.setMatrixAt(i * 2 + e, offset.makeTranslation(e ? 0.065 : -0.065, 0.76, 0.075).premultiply(place));
        pupils.setMatrixAt(i * 2 + e, offset.makeTranslation(e ? 0.065 : -0.065, 0.77, 0.112).premultiply(place));
      }
      flags.setMatrixAt(i, offset.makeRotationZ(Math.sin((now / 1000) * f.beat * 1.3 + f.t) * 0.6).setPosition(0.2, 0.62, 0.05).premultiply(place));
    });
    for (const m of [...bodies, eyes, pupils, flags]) m.instanceMatrix.needsUpdate = true;
  });

  /* Candles at the far end */
  const wicks = [];
  for (const x of [-2.75, 2.75]) {
    const stick = mesh(lathe([[0.3, 0], [0.28, 0.06], [0.07, 0.14], [0.05, 0.42], [0.1, 0.5], [0.05, 0.58], [0.14, 0.7], [0.1, 0.74]]), brass, x, -0.03, 1.15 + BACK);
    const flame = new THREE.Mesh(new THREE.SphereGeometry(0.075, 10, 10), glow('#ffd76a', 4));
    flame.position.y = 1.42;
    stick.add(mesh(new THREE.CylinderGeometry(0.07, 0.075, 0.62, 14), cream, 0, 1.02, 0), flame);
    table.add(stick);
    wicks.push(flame);
  }

  /* Lights */
  const hemi = new THREE.HemisphereLight('#ffe9cf', '#7a4a36', 1);
  const sun = new THREE.DirectionalLight('#ffc98a', 3);
  sun.position.set(8, 11, -11);
  sun.target.position.set(0, 0, MID);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -10, right: 10, top: 11, bottom: -11, far: 36 });
  sun.shadow.normalBias = 0.035;
  sun.shadow.radius = 4;
  scene.add(hemi, sun, sun.target, fire);
  scene.background = new THREE.Color(THEMES[0].fog);

  const now = { ...THEMES[0] };
  let theme = 0;
  let flash = 0;
  let nextFlash = 4;
  const api = {
    cake,
    table, cloth, crowd, height, sun, frames,
    bloom: 0.3,
    onThunder: null,
    get theme() {
      return theme;
    },
    setTheme(n) {
      if (theme === n) return;
      theme = n;
      pane.map = skies[n];
      nextFlash = 2.5;
    },
    // A bump travelling through the cloth.
    wave(x, z, power = 0.25, speed = 7, fade = 0.9, squish = 1) {
      waves.push({ x, z, r: 0, power, speed, fade, squish, life: 1 });
      swing.v += power * 2;
    },
    lightning() {
      flash = 1;
      api.onThunder?.();
    },
    update(ms, dt, beat, quality) {
      const goal = THEMES[theme];
      const k = 1 - Math.exp(-dt * 1.6);
      for (const n of ['hemi', 'sun', 'fire', 'env', 'disco', 'rain', 'bloom']) now[n] += (goal[n] - now[n]) * k;
      hemi.color.lerp(color.set(goal.sky), k);
      hemi.groundColor.lerp(color.set(goal.ground), k);
      sun.color.lerp(color.set(goal.sunColor), k);
      scene.background.lerp(color.set(goal.fog), k);
      if (theme === 1 && (nextFlash -= dt) < 0) {
        nextFlash = 5 + Math.random() * 9;
        api.lightning();
      }
      flash = Math.max(0, flash - dt * 2.6);
      const bolt = flash > 0 && (flash > 0.75 || (flash < 0.55 && flash > 0.3)) ? flash : flash * 0.2;
      hemi.intensity = now.hemi + bolt * 3.5;
      pane.color.setScalar(1 + bolt * 4);
      sun.intensity = now.sun + bolt * 5;
      scene.environmentIntensity = now.env;
      api.bloom = now.bloom + bolt * 0.3;
      fire.intensity = now.fire * (0.85 + Math.sin(ms / 80) * 0.1 + Math.sin(ms / 33) * 0.07);
      flames.forEach((f, i) => f.scale.set(1 + Math.sin(ms / 90 + i * 2) * 0.16, 1 + Math.sin(ms / 70 + i * 3) * 0.22, 1));
      wicks.forEach((f, i) => f.scale.set(1 + Math.sin(ms / 60 + i) * 0.12, 1.9 + Math.sin(ms / 85 + i) * 0.25, 1));
      swing.v += (-swing.a * 9 - swing.v * 0.6) * dt;
      swing.a += swing.v * dt;
      chandelier.rotation.set(Math.sin(ms / 2400) * 0.03, 0, swing.a * 0.22 + Math.sin(ms / 1900) * 0.03);

      rainMat.opacity = now.rain * 0.6;
      if (now.rain > 0.02) {
        drops.forEach((d, i) => {
          d.y -= d.v * dt;
          if (d.y < 0) d.y += 6;
          rainPos.set([d.x, 0.4 + d.y, 0.14, d.x - 0.06, 0.4 + Math.min(d.y + 0.4, 6), 0.14], i * 6);
        });
        rain.geometry.attributes.position.needsUpdate = true;
      }
      const pulse = Math.exp(-beat.since * 4);
      ball.position.y = 13 - now.disco * 5.4;
      ball.rotation.y = ms / 1400;
      beams.forEach((b, i) => {
        b.material.opacity = now.disco * (0.018 + pulse * 0.03);
        b.visible = now.disco > 0.02;
        b.rotation.set(Math.sin(ms / 900 + i * 1.3) * 0.45, 0, Math.cos(ms / 1150 + i * 2) * 0.35 + (i % 2 ? -0.45 : 0.45));
      });
      spots.forEach((l, i) => {
        l.intensity = now.disco * (26 + pulse * 40);
        l.target.position.set(Math.sin(ms / 800 + i * 3) * 3, 0, MID + Math.cos(ms / 1000 + i * 2) * 5);
      });
      tileMat.opacity = now.disco * (0.4 + pulse * 0.45);
      tiles.visible = now.disco > 0.02;
      if (tiles.visible && beat.count !== tiles.userData.beat) {
        tiles.userData.beat = beat.count;
        for (let i = 0; i < tiles.count; i++) tiles.setColorAt(i, color.setHSL(((i % LANES) * 0.11 + Math.floor(i / LANES) * 0.07 + beat.count * 0.13) % 1, 0.95, (i * 7 + beat.count) % 3 ? 0.06 : 0.42));
        tiles.instanceColor.needsUpdate = true;
      }
      for (const t of ticks) t(ms, dt, beat, quality);
    },
  };
  return api;
}
export const podiumSpot = (place) => new THREE.Vector3([0.8, 2.4, -0.8, -2.4][place - 1], [1, 0.72, 0.5, 0.33][place - 1], PODIUM_Z);
