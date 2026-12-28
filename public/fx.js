// Particles, in three pools so that hundreds of them cost three draw calls.
import * as THREE from 'three';

const dummy = new THREE.Object3D();
const tint = new THREE.Color();
const hidden = new THREE.Matrix4().makeScale(0, 0, 0);

class Pool {
  constructor(scene, geo, material, count) {
    this.mesh = new THREE.InstancedMesh(geo, material, count);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = true;
    this.items = Array.from({ length: count }, (_, i) => (this.mesh.setMatrixAt(i, hidden), this.mesh.setColorAt(i, tint.set('#fff')), { life: 0 }));
    this.next = 0;
    scene.add(this.mesh);
  }
  add(item, color) {
    const i = this.next;
    this.next = (i + 1) % this.items.length;
    this.items[i] = { drag: 0, gravity: 9, floor: -99, bounce: 0.35, spin: new THREE.Vector3(Math.random() * 12 - 6, Math.random() * 12 - 6, Math.random() * 12 - 6), rot: new THREE.Euler(Math.random() * 6, Math.random() * 6, 0), ...item };
    this.mesh.setColorAt(i, tint.set(color));
    this.mesh.instanceColor.needsUpdate = true;
  }
  update(dt) {
    let any = false;
    this.items.forEach((b, i) => {
      if (b.life <= 0) return;
      any = true;
      b.life -= dt;
      if (b.life <= 0) return this.mesh.setMatrixAt(i, hidden);
      b.v.y -= b.gravity * dt;
      b.v.multiplyScalar(Math.exp(-b.drag * dt));
      b.p.addScaledVector(b.v, dt);
      if (b.flutter) b.p.x += Math.sin(b.life * 7 + i) * dt * 0.6;
      if (b.p.y < b.floor) {
        b.p.y = b.floor;
        b.v.set(b.v.x * 0.55, Math.abs(b.v.y) * b.bounce, b.v.z * 0.55);
        b.spin.multiplyScalar(0.6);
      }
      dummy.position.copy(b.p);
      b.rot.x += b.spin.x * dt;
      b.rot.y += b.spin.y * dt;
      b.rot.z += b.spin.z * dt;
      dummy.rotation.copy(b.rot);
      dummy.scale.setScalar(b.size * Math.min(1, b.life * 3));
      dummy.updateMatrix();
      this.mesh.setMatrixAt(i, dummy.matrix);
    });
    if (any) this.mesh.instanceMatrix.needsUpdate = true;
  }
}

class Puffs {
  constructor(scene, count, additive) {
    this.count = count;
    this.items = Array.from({ length: count }, () => ({ life: 0 }));
    this.next = 0;
    const geo = new THREE.BufferGeometry();
    this.pos = new THREE.BufferAttribute(new Float32Array(count * 3), 3);
    this.look = new THREE.BufferAttribute(new Float32Array(count * 4), 4);
    this.size = new THREE.BufferAttribute(new Float32Array(count), 1);
    geo.setAttribute('position', this.pos).setAttribute('look', this.look).setAttribute('size', this.size);
    this.mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending, uniforms: { scale: { value: 600 } },
      vertexShader: 'attribute vec4 look; attribute float size; uniform float scale; varying vec4 c; void main(){ c=look; vec4 m=modelViewMatrix*vec4(position,1.); gl_PointSize=size*scale/-m.z; gl_Position=projectionMatrix*m; }',
      fragmentShader: 'varying vec4 c; void main(){ float d=length(gl_PointCoord-.5)*2.; float a=smoothstep(1.,.15,d)*c.a; if(a<.01) discard; gl_FragColor=vec4(c.rgb,a); }',
    });
    this.points = new THREE.Points(geo, this.mat);
    this.points.frustumCulled = false;
    scene.add(this.points);
  }
  add(item, color) {
    const i = this.next;
    this.next = (i + 1) % this.count;
    tint.set(color);
    this.items[i] = { grow: 0.6, drag: 1.5, gravity: -0.4, alpha: 0.6, ...item, max: item.life, r: tint.r, g: tint.g, b: tint.b };
  }
  update(dt) {
    this.items.forEach((b, i) => {
      if (b.life <= 0) return this.size.setX(i, 0);
      b.life -= dt;
      b.v.y -= b.gravity * dt;
      b.v.multiplyScalar(Math.exp(-b.drag * dt));
      b.p.addScaledVector(b.v, dt);
      b.size += b.grow * dt;
      this.pos.setXYZ(i, b.p.x, b.p.y, b.p.z);
      this.look.setXYZW(i, b.r, b.g, b.b, Math.max(0, b.life / b.max) * b.alpha);
      this.size.setX(i, b.size);
    });
    this.pos.needsUpdate = this.look.needsUpdate = this.size.needsUpdate = true;
  }
}

export const PARTY = ['#ffd34d', '#ff5d7a', '#58c4ff', '#7ee081', '#b48cff', '#ff9a3d'];
const jitter = (n) => (Math.random() - 0.5) * n;
const any = (list) => list[Math.floor(Math.random() * list.length)];

export function createFx(scene) {
  const shards = new Pool(scene, new THREE.TetrahedronGeometry(0.1), new THREE.MeshStandardMaterial({ roughness: 0.35, flatShading: true }), 260);
  const paper = new Pool(scene, new THREE.BoxGeometry(0.1, 0.006, 0.065), new THREE.MeshStandardMaterial({ roughness: 0.6 }), 420);
  const globs = new Pool(scene, new THREE.SphereGeometry(0.075, 10, 8), new THREE.MeshStandardMaterial({ roughness: 0.12 }), 200);
  const smoke = new Puffs(scene, 260, false);
  const glow = new Puffs(scene, 260, true);
  const rings = [];
  const ringGeo = new THREE.RingGeometry(0.82, 1, 48);
  const speed = (n) => new THREE.Vector3(jitter(n), Math.random() * n * 0.6, jitter(n));
  return {
    update(dt) {
      for (const p of [shards, paper, globs, smoke, glow]) p.update(dt);
      for (let i = rings.length - 1; i >= 0; i--) {
        const r = rings[i];
        r.t += dt / r.life;
        if (r.t >= 1) {
          scene.remove(r.m);
          r.m.material.dispose();
          rings.splice(i, 1);
          continue;
        }
        r.m.scale.setScalar(0.1 + r.size * (1 - (1 - r.t) ** 3));
        r.m.material.opacity = (1 - r.t) * 0.8;
      }
    },
    setScale(px) {
      smoke.mat.uniforms.scale.value = glow.mat.uniforms.scale.value = px;
    },
    shatter(at, colors, floor, count = 46) {
      for (let i = 0; i < count; i++) shards.add({ p: at.clone().add(speed(0.4)), v: new THREE.Vector3(jitter(7), 2 + Math.random() * 5, jitter(7)), size: 0.5 + Math.random() * 1.5, life: 2 + Math.random() * 1.6, floor }, any(colors));
    },
    confetti(at, count = 60, up = 6, floor = 0.02, spread = 5) {
      for (let i = 0; i < count; i++) paper.add({ p: at.clone(), v: new THREE.Vector3(jitter(spread), up * (0.5 + Math.random() * 0.7), jitter(spread)), size: 0.7 + Math.random() * 0.9, life: 3 + Math.random() * 2.5, gravity: 4.4, drag: 0.9, floor, bounce: 0.05, flutter: true }, any(PARTY));
    },
    rain(centre, count = 8) {
      for (let i = 0; i < count; i++) paper.add({ p: centre.clone().add(new THREE.Vector3(jitter(7), 5, jitter(6))), v: new THREE.Vector3(0, -0.5, 0), size: 0.8 + Math.random() * 0.7, life: 5, gravity: 1.5, drag: 1, floor: 0.02, bounce: 0, flutter: true }, any(PARTY));
    },
    puff(at, { color = '#fff4e0', count = 8, size = 0.14, force = 1.4, life = 0.7, alpha = 0.55, up = 0 } = {}) {
      for (let i = 0; i < count; i++) smoke.add({ p: at.clone().add(new THREE.Vector3(jitter(0.25), 0, jitter(0.25))), v: speed(force).setY(Math.random() * force * 0.5 + up), size: size * (0.6 + Math.random() * 0.8), life: life * (0.6 + Math.random() * 0.6), alpha }, color);
    },
    spark(at, { color = '#ffd76a', count = 14, size = 0.06, force = 4, life = 0.6, gravity = 5 } = {}) {
      for (let i = 0; i < count; i++) glow.add({ p: at.clone(), v: speed(force), size: size * (0.5 + Math.random()), life: life * (0.5 + Math.random()), grow: -0.03, gravity, drag: 0.8, alpha: 1 }, color);
    },
    drops(at, color, count = 18, force = 4, size = 0.7) {
      for (let i = 0; i < count; i++) globs.add({ p: at.clone(), v: new THREE.Vector3(jitter(force), 1.5 + Math.random() * force * 0.7, jitter(force)), size: size * (0.5 + Math.random() * 0.8), life: 1.1, floor: 0.03, bounce: 0.1 }, color);
    },
    ring(at, { color = '#ffffff', size = 1.6, life = 0.5 } = {}) {
      const m = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color, transparent: true, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending }));
      m.position.copy(at).setY(at.y + 0.04);
      m.rotation.x = -Math.PI / 2;
      m.scale.setScalar(0.1);
      scene.add(m);
      rings.push({ m, size, life, t: 0 });
    },
  };
}
