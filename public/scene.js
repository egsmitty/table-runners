// The show. It is told what happened and acts it out; it never decides anything.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { loadCast, makeCat, Racer } from './cast.js';
import { createFx, PARTY } from './fx.js';
import { bubbleWrap, loadProps, prop } from './props.js';
import { buildRoom, FLOOR, podiumSpot, PODIUM_Z } from './room.js';
import { applyEvent, CAST, ENTRANCE, LENGTH, ranking, revealTime, SHOW, TITLE } from './shared.js';
import { play as sound } from './sound.js';
import { beat } from './music.js';

const at = (lane, y, h = 0) => new THREE.Vector3(lane - 2.5, h, -y);
const heading = (dir) => (dir > 0 ? Math.PI : 0);
const smooth = (t) => t * t * (3 - 2 * t);
const outBack = (t) => 1 + 2.7 * (t - 1) ** 3 + 1.7 * (t - 1) ** 2;
const { lerp, clamp } = THREE.MathUtils;
const std = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.4, ...o });

export const faceOf = (who) => `/faces/${who}.webp`; // made by portraits.html

export async function createScene(canvas, hooks, cast) {
  const [props] = await Promise.all([loadProps(), loadCast()]);
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches; // no shaking, flashing or swaying
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.92;
  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 90);

  const pool = new Map(); // everybody who has been on so far
  const racers = [];

  const room = buildRoom(scene);
  const { table } = room;
  const fx = createFx(scene);
  const cat = makeCat();
  cat.root.visible = false;
  cat.root.scale.setScalar(1.75);
  cat.root.rotation.y = -Math.PI / 2;
  scene.add(cat.root);
  // Bring in the racers for a new game, and hang their pictures on the wall.
  const pictures = new THREE.ImageLoader();
  let hung = 0;
  function seat(cast) {
    racers.forEach((r) => (table.remove(r.root), scene.remove(r.scarf.mesh)));
    cast.forEach((who, i) => {
      if (!pool.has(who)) pool.set(who, new Racer(who));
      const r = (racers[i] = pool.get(who));
      r.index = i;
      r.setGhost(false);
      Object.assign(r, { live: true, air: false, lift: 0, action: 'idle', mood: 'calm' });
      r.root.visible = true;
      r.pose.rotation.set(0, 0, 0);
      r.root.rotation.set(0, Math.PI, 0);
      r.root.position.copy(at(i + 1, 0));
      r.last.copy(r.root.position);
      r.scarf.first = true;
      table.add(r.root);
      scene.add(r.scarf.mesh);
    });
    const mine = ++hung;
    cast.forEach((who, i) => pictures.load(faceOf(who), (img) => {
      if (mine !== hung) return;
      const c = document.createElement('canvas');
      c.width = 240;
      c.height = 300;
      const g = c.getContext('2d');
      g.fillStyle = `#${new THREE.Color(CAST[who].color).lerp(new THREE.Color('#fff4e0'), 0.7).getHexString()}`;
      g.fillRect(0, 0, 240, 300);
      g.drawImage(img, -20, 20, 280, 280);
      const m = new THREE.CanvasTexture(c);
      m.colorSpace = THREE.SRGBColorSpace;
      room.frames[i].map?.dispose();
      Object.assign(room.frames[i], { map: m, needsUpdate: true });
    }));
  }

  seat(cast);

  /* ---------- Lens: glow, vignette, colour split and speed lines ---------- */
  const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 }));
  const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.35, 0.5, 2.3) /* only things brighter than any lit surface glow */;
  const lens = new ShaderPass({
    uniforms: { tDiffuse: { value: null }, punch: { value: 0 }, speed: { value: 0 }, flash: { value: 0 }, time: { value: 0 }, dark: { value: 0.5 } },
    vertexShader: 'varying vec2 u; void main(){ u=uv; gl_Position=vec4(position.xy,0.,1.); }',
    fragmentShader: `uniform sampler2D tDiffuse; uniform float punch,speed,flash,time,dark; varying vec2 u;
      void main(){ vec2 d=u-.5; float r=length(d); vec2 s=d*punch*.05*r;
        vec3 c=vec3(texture2D(tDiffuse,u+s).r,texture2D(tDiffuse,u).g,texture2D(tDiffuse,u-s).b);
        float a=atan(d.y,d.x); float n=fract(sin(floor(a*46.)*91.7+floor(time*22.)*13.1)*4375.5);
        c+=step(.8,n)*smoothstep(.34,.75,r)*speed*.4;
        c*=1.-smoothstep(.35,.95,r)*dark; gl_FragColor=vec4(mix(c,vec3(1.),flash),1.); }`,
  });
  composer.addPass(new RenderPass(scene, camera));
  composer.addPass(bloom);
  composer.addPass(new OutputPass());
  composer.addPass(lens);
  const punch = { v: 0, speed: 0, speedGoal: 0, flash: 0 };

  // 2 is everything, 1 is lighter, 0 is for tired phones.
  let quality = matchMedia('(pointer: coarse)').matches ? 1 : 2;
  let tv = null; // in TV mode: how much of the picture is behind the panel on the right
  function applyQuality() {
    const { clientWidth: w, clientHeight: h } = canvas;
    if (!w || !h) return;
    const ratio = Math.min(devicePixelRatio, tv === null ? [1, 1.5, 2][quality] : [900, 1080, 1440][quality] / h); // a 4K TV is more than most laptops can fill
    renderer.setPixelRatio(ratio);
    renderer.setSize(w, h, false);
    composer.setPixelRatio(ratio);
    composer.setSize(w, h);
    bloom.setSize((w * ratio) / 2, (h * ratio) / 2);
    const size = [512, 1024, 2048][quality];
    if (room.sun.shadow.mapSize.x !== size) {
      room.sun.shadow.mapSize.set(size, size);
      room.sun.shadow.map?.dispose();
      room.sun.shadow.map = null;
    }
    camera.aspect = w / h;
    if (tv) camera.setViewOffset(w, h, (w * tv) / 2, h * 0.06, w, h); // the middle of what is left, above the commentary
    else if (tv === 0) camera.setViewOffset(w, h, -w * 0.13, -h * 0.13, w * 1.26, h * 1.26); // the lobby's narrow strip: a step back, so that all four fit
    else camera.clearViewOffset();
    camera.updateProjectionMatrix();
    fx.setScale((h * ratio) / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))));
  }
  // Resizing blanks the canvas, so draw again before anyone sees that.
  let ready = false;
  new ResizeObserver(() => (applyQuality(), ready && draw())).observe(canvas);
  applyQuality();
  let frames = 0;
  let before = 0;
  let measured = performance.now();
  document.addEventListener('visibilitychange', () => {
    frames = 0; // a hidden page is not a slow one
    measured = performance.now();
  });
  function watchSpeed(now) {
    if (now - before > 1000) {
      frames = 0;
      measured = now;
    }
    before = now;
    frames++;
    if (now - measured < 4000) return;
    const fps = (frames * 1000) / (now - measured);
    if (fps < 34 && quality > 0 && document.visibilityState === 'visible') {
      quality--;
      applyQuality();
    }
    frames = 0;
    measured = now;
  }

  /* ---------- Time ---------- */
  const tweens = new Set();
  // One move starts exactly when the last one ended, or a frame is lost each time and long cards fall behind.
  let edge = 0;
  const tween = (ms, fn) => new Promise((done) => {
    const now = performance.now();
    tweens.add({ start: now - edge < 60 ? edge : now, ms, fn, done });
  });
  const wait = (ms) => tween(ms, () => {});
  let pace = 1; // slow motion for everything that floats, flies or wobbles

  /* ---------- The director ---------- */
  let mode = 'line';
  let shot = null; // { eye, look, fov, until }
  let focus = null;
  let shake = 0;
  const cam = { eye: new THREE.Vector3(3, 4, -12), look: new THREE.Vector3(0, 0.5, 0), fov: 40, kick: 0 };
  const tall = () => clamp(1.3 / (camera.aspect * (1 - (tv ?? 0))), 0.9, 2.2);
  // `star` is the racer this shot is about: anyone standing in the way is hidden until it is over.
  // `low` shots look along the table from the finish, right through the cakes, so those go too.
  let zoomed = false; // the zoom button: the whole table, and no close-ups
  function cut(eye, look, { fov = 40, ms = 1200, hard = true, star = null, low = false } = {}) {
    if (zoomed) return;
    shot = { eye, look, fov, star, low, until: performance.now() + ms };
    if (!hard) return;
    cam.eye.copy(typeof eye === 'function' ? eye() : eye);
    cam.look.copy(typeof look === 'function' ? look() : look);
    cam.fov = fov;
    // The lens moves at once too, or words said on this very beat land where the last shot had them.
    camera.position.copy(cam.eye);
    camera.fov = fov;
    camera.updateProjectionMatrix();
    camera.lookAt(cam.look);
    camera.updateMatrixWorld();
  }
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  function goal(now) {
    if (zoomed) return { eye: V(3.2, 9 * tall(), -6.2 - 11.5 * tall()), look: V(0, -0.4, -5.6), fov: 42, k: 4 };
    if (shot && now < shot.until) return { eye: typeof shot.eye === 'function' ? shot.eye() : shot.eye, look: typeof shot.look === 'function' ? shot.look() : shot.look, fov: shot.fov, k: 7 };
    shot = null;
    const t = tall();
    const drift = calm ? 0 : Math.sin(now / 5200);
    if (mode === 'line') {
      if (focus !== null) {
        const p = racers[focus].root.position;
        return { eye: V(p.x + 0.7, 1.05, -2.9 * t), look: V(p.x, 0.72, 0), fov: 36, k: 3.4 };
      }
      return { eye: V(drift * 1.8, 1.7 + Math.cos(now / 4300) * 0.25, -4.7 * t), look: V(0, 0.68, 0), fov: 38, k: 1.8 };
    }
    if (mode === 'podium') return { eye: V(drift * 1.2, 2, PODIUM_Z - 7.1 * t), look: V(0, 0.95, PODIUM_Z), fov: 40, k: 2 };
    const live = racers.filter((r) => r.live).map((r) => r.root.position);
    const front = live.length ? Math.min(...live.map((p) => p.z)) : -LENGTH;
    const rear = live.length ? Math.max(...live.map((p) => p.z)) : -LENGTH;
    const mid = front * 0.6 + rear * 0.4;
    const wide = 1 + Math.max(0, rear - front) * 0.055;
    const near = front < -LENGTH + 3 ? 0.88 : 1; // lean in for the finish
    return { eye: V(2.1 + drift * 1.2, 4.1 * t * wide * near, mid - 6 * t * wide * near), look: V(drift * 0.25, 0.1, mid + 0.1), fov: 42, k: 2.6 };
  }

  /* ---------- Every frame ---------- */
  let last = performance.now();
  function frame() {
    const now = performance.now();
    const real = Math.min((now - last) / 1000, 0.1);
    const dt = real * pace;
    last = now;
    for (const t of [...tweens]) {
      const k = clamp((now - t.start) / t.ms, 0, 1);
      t.fn(k);
      if (k === 1) {
        tweens.delete(t);
        edge = Math.max(edge, t.start + t.ms);
        t.done();
      }
    }
    film(now);
    const pulse = beat(now);
    room.update(now, dt, pulse, quality);
    fx.update(dt);
    const lead = racers.filter((r) => r.live).sort((a, b) => a.root.position.z - b.root.position.z)[0];
    racers.forEach((r, i) => {
      if (r.ghost && !rolling) {
        const s = i % 2 ? 1 : -1;
        const spot = V(s * 3.5, 1.5 + Math.sin(now / 700 + i) * 0.18, clamp((lead?.root.position.z ?? PODIUM_Z) + (i > 1 ? 1.9 : 0.4), PODIUM_Z, 0));
        const cake = mode === 'podium' && r.cake;
        if (cake) spot.copy(podiumSpot(cake)).setY(podiumSpot(cake).y + 0.25 + Math.sin(now / 700 + i) * 0.08);
        r.root.position.lerp(spot, 1 - Math.exp(-dt * (cake ? 2.5 : 1.3)));
        r.root.rotation.y = cake ? Math.PI : Math.atan2(-r.root.position.x, (lead?.root.position.z ?? PODIUM_Z) - r.root.position.z);
        if (Math.random() < dt * 3) fx.spark(r.root.position.clone().setY(r.root.position.y + 0.3), { color: '#bfe8ff', count: 1, force: 0.6, gravity: 0.6, life: 1 });
      }
      // Watch whatever is interesting: the camera at the start line, the leader during a race.
      if (mode !== 'race' || r === lead) r.gaze.copy(mode === 'race' ? V(r.root.position.x, 0.8, r.root.position.z - 6) : camera.position);
      else if (lead) lead.root.getWorldPosition(r.gaze).setY(0.7);
      if (danger.value) r.gaze.copy(danger.value);
      r.pose.position.y = (r.lift ?? 0) + (r.live && !r.air ? room.height(r.root.position.x, r.root.position.z) : 0);
      r.update(now, dt);
      if (r.action === 'run' && r.live && now > (r.dust ?? 0)) {
        r.dust = now + 90;
        const p = r.root.position.clone().setY(0.05);
        fx.puff(p, { count: 1, size: 0.1, force: 0.5, life: 0.45, alpha: 0.4 });
        if (rushing) fx.spark(p.setY(0.4), { color: r.color, count: 2, force: 1.2, gravity: 0, life: 0.5, size: 0.12 });
      }
      if (r.who === 0 && !r.ghost && r.root.visible && Math.random() < dt * (r.action === 'run' ? 14 : 2.5)) fx.puff(r.root.localToWorld(V(0.62, 0.75, 0)), { color: '#ffffff', count: 1, size: 0.07, force: 0.3, up: 0.5, life: 0.9, alpha: 0.35 });
    });
    for (const s of stickies) {
      const r = racers[s.i];
      s.m.position.set(r.root.position.x, 0.02, r.root.position.z);
    }
    if (mode === 'podium' && partying) fx.rain(V(0, 1, PODIUM_Z), Math.random() < dt * 9 ? 3 : 0);

    const g = goal(now);
    const k = 1 - Math.exp(-real * g.k);
    cam.eye.lerp(g.eye, k);
    cam.look.lerp(g.look, k);
    cam.fov = lerp(cam.fov, g.fov, k);
    cam.kick *= Math.exp(-real * 5);
    shake *= Math.exp(-real * 5.5);
    camera.position.copy(cam.eye);
    const j = (n) => Math.sin(now / 19 + n * 7.1) * Math.sin(now / 31 + n * 3.3) * shake;
    camera.position.add(V(j(1), j(2), j(3)));
    camera.fov = cam.fov + cam.kick;
    camera.updateProjectionMatrix();
    camera.lookAt(cam.look);
    const star = shot?.star;
    room.cake.visible = !(shot ? shot.low : mode === 'race' && !room.cake.visible && camera.position.y < 2.9); // back once the camera is over them
    for (const r of racers) {
      const hide = (!room.cake.visible && !r.live && !r.ghost) || Boolean(star && star !== r && !r.ghost && inTheWay(r.root.position, star.root.position));
      r.pose.visible = !hide;
      r.scarf.mesh.material.visible = !hide;
    }
    placeTags(now);
    camera.rotation.z += j(4) * 0.12;

    punch.v *= Math.exp(-real * 4);
    punch.flash *= Math.exp(-real * 6);
    punch.speed = lerp(punch.speed, punch.speedGoal, 1 - Math.exp(-real * 6));
    draw(real);
    watchSpeed(now);
  }
  function draw(real = 0) {
    if (quality === 0) renderer.render(scene, camera);
    else {
      bloom.strength = room.bloom;
      Object.assign(lens.uniforms.punch, { value: 0.02 + punch.v });
      lens.uniforms.speed.value = punch.speed * 0.4;
      lens.uniforms.flash.value = calm ? 0 : Math.min(0.3, punch.flash * 0.4);
      lens.uniforms.time.value = performance.now() / 1000;
      composer.render(real);
    }
  }

  const way = new THREE.Line3();
  const spot = new THREE.Vector3();
  function inTheWay(p, star) {
    way.start.copy(camera.position).setY(0);
    way.end.copy(star).setY(0);
    const t = way.closestPointToPointParameter(p, false);
    return t > 0 && t < 0.98 && way.at(t, spot).distanceTo(V(p.x, 0, p.z)) < 0.85;
  }

  /* ---------- Signs over their heads ---------- */
  const signs = new Map(); // text -> texture
  function signFor(text, color) {
    if (!signs.has(text)) {
      const c = document.createElement('canvas');
      c.width = 512;
      c.height = 112;
      const g = c.getContext('2d');
      g.font = '900 62px "Trebuchet MS", "Segoe UI", sans-serif';
      const w = Math.min(500, g.measureText(text).width + 56);
      g.fillStyle = '#1d1418';
      g.beginPath();
      g.roundRect(256 - w / 2, 6, w, 100, 30);
      g.fill();
      g.fillStyle = color;
      g.beginPath();
      g.roundRect(263 - w / 2, 13, w - 14, 86, 24);
      g.fill();
      g.fillStyle = '#fff';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(text, 256, 58, 470);
      const t = new THREE.CanvasTexture(c);
      t.colorSpace = THREE.SRGBColorSpace;
      signs.set(text, t);
    }
    return signs.get(text);
  }
  const tags = racers.map(() => {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, depthTest: false, sizeAttenuation: false, toneMapped: false }));
    s.renderOrder = 20;
    s.visible = false;
    scene.add(s);
    return s;
  });
  // A bouncing arrow and a ring show whose card this is.
  const pointer = new THREE.Group();
  const pointerMat = new THREE.MeshBasicMaterial({ color: '#fff', toneMapped: false });
  const cone = new THREE.Mesh(new THREE.ConeGeometry(0.17, 0.32, 20).rotateX(Math.PI), pointerMat);
  const hoop = new THREE.Mesh(new THREE.TorusGeometry(0.58, 0.07, 10, 44).rotateX(Math.PI / 2), pointerMat);
  hoop.position.y = 0.06;
  pointer.add(cone, hoop);
  pointer.visible = false;
  scene.add(pointer);
  let pointed = null;
  function pointAt(i) {
    pointed = i ?? null;
    if (pointed !== null) pointerMat.color.set(racers[pointed].color);
  }
  let board = []; // the racers as shown so far
  let ended = false; // no signs once the race is over
  function placeTags(now) {
    racers.forEach((r, i) => {
      const x = board[i];
      const text = mode !== 'race' || ended || !x || x.place ? null : x.out ? 'OUT' : x.down ? 'DOWN' : x.stuck ? `STUCK ×${x.stuck}` : x.nap ? 'ASLEEP' : x.dir < 0 ? (canvas.clientWidth < 600 ? '↩' : '↩ WRONG WAY') : null;
      const tag = tags[i];
      tag.visible = Boolean(text) && !r.air && r.root.visible && r.pose.visible && !shot;
      if (!tag.visible) return;
      if (tag.name !== text) {
        tag.name = text;
        tag.material.map = signFor(text, x.out ? '#c0271a' : x.down ? '#c46a00' : x.stuck ? '#a86f00' : x.nap ? '#3a62b5' : '#7a3cc2');
        tag.material.needsUpdate = true;
      }
      const size = (tv !== null ? canvas.clientHeight / 26 : canvas.clientWidth < 600 ? 25 : 36) / canvas.clientHeight * 2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)); // in pixels, whatever the screen
      tag.scale.set(size * (512 / 112), size, 1);
      tag.position.copy(r.root.position).setY(r.root.position.y + (x.down && !x.out ? 1.25 : r.bubble ? 1.85 : 1.6));
    });
    const r = racers[pointed];
    pointer.visible = Boolean(r && r.live && mode === 'race' && r.pose.visible && !shot?.star); // a close-up needs no pointing out
    if (!pointer.visible) return;
    pointer.position.copy(r.root.position);
    cone.position.y = (tags[pointed].visible ? 1.95 : 1.65) + (r.bubble ? 0.25 : 0) + (calm ? 0 : Math.abs(Math.sin(now / 170)) * 0.2);
    hoop.scale.setScalar(calm ? 1 : 1 + Math.sin(now / 170) * 0.07);
  }

  const screen = new THREE.Vector3();
  function pop(text, p, color = '#ffd34d') {
    screen.copy(p).project(camera);
    if (screen.z < 1) hooks.pop(text, clamp(screen.x * 0.5 + 0.5, 0.16, 0.84), clamp(0.5 - screen.y * 0.5, 0.18, 0.8), color);
  }
  function hit(power, p) {
    if (calm) power = 0;
    power *= 0.45; // a nudge, not an earthquake
    shake = Math.max(shake, power);
    punch.v = Math.max(punch.v, power * 1.5);
    cam.kick = -power * 12;
    if (p) room.wave(p.x, p.z, power * 0.5);
  }
  const cheer = (n) => (room.crowd.mood = Math.max(room.crowd.mood, n));
  const top = (r, h = 1.1) => r.root.position.clone().setY(r.root.position.y + h);

  /* ---------- Props ---------- */
  const danger = { value: null };
  let rushing = false;
  let partying = false;
  const puddles = new Map();
  const stickies = [];
  const gravyMat = std('#6b3410', { roughness: 0.04 });
  const honeyMat = new THREE.MeshPhysicalMaterial({ color: '#ffab0f', roughness: 0.06, transparent: true, opacity: 0.85, clearcoat: 1, emissive: '#a85a00', emissiveIntensity: 0.3 });
  const make = (geo, m, x = 0, y = 0, z = 0) => {
    const o = new THREE.Mesh(geo, m);
    o.position.set(x, y, z);
    o.castShadow = true;
    return o;
  };
  const group = (...kids) => new THREE.Group().add(...kids);
  // Bring a prop on stage for one bit, then take it away.
  function stage(name) {
    const p = prop(name);
    scene.add(p);
    p.leave = () => scene.remove(p);
    return p;
  }
  // Loose parts, such as a cork or a clapper, are called after their prop.
  const part = (p, name) => p.getObjectByName(`${p.name}_${name}`);
  const toot = new THREE.TorusGeometry(0.3, 0.022, 8, 40); // a honk you can see
  const beam = new THREE.CylinderGeometry(0.2, 0.95, 6, 40, 1, true).translate(0, 3, 0);
  const beamMat = new THREE.ShaderMaterial({
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
    vertexShader: 'varying vec3 n, v; varying float h; void main(){ vec4 p=modelViewMatrix*vec4(position,1.); n=normalMatrix*normal; v=-p.xyz; h=uv.y; gl_Position=projectionMatrix*p; }',
    fragmentShader: 'varying vec3 n, v; varying float h; void main(){ float f=abs(dot(normalize(n),normalize(v))); gl_FragColor=vec4(vec3(1.,.86,.55)*f*f*(.03+h*.35),1.); }', // soft at the sides, strongest near the lamp
  });
  const lit = new THREE.CircleGeometry(0.95, 40).rotateX(-Math.PI / 2);
  const litMat = new THREE.MeshBasicMaterial({ color: '#ffdf9a', transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false });

  const key = (lane, y) => `${lane},${y}`;
  const blobGeo = new THREE.SphereGeometry(1, 20, 12); // shared, so spills cost nothing
  function addPuddle({ lane, y }) {
    const g = new THREE.Group();
    for (const [x, z, r] of [[0, 0, 0.36], [0.24, 0.16, 0.18], [-0.25, 0.12, 0.2], [0.05, -0.27, 0.16], [-0.18, -0.2, 0.13]]) {
      const m = make(blobGeo, gravyMat, x, 0, z);
      m.scale.set(r, r * 0.13, r);
      g.add(m);
    }
    g.position.copy(at(lane, y, 0.02));
    g.rotation.y = lane * 2 + y;
    table.add(g);
    puddles.set(key(lane, y), g);
    return g;
  }
  function clearSpill(lane, y) {
    const g = puddles.get(key(lane, y));
    if (g) table.remove(g);
    puddles.delete(key(lane, y));
  }
  function setWrap(i, on) {
    const r = racers[i];
    if (on && !r.bubble) r.squash.add((r.bubble = bubbleWrap()));
    else if (!on && r.bubble) {
      r.squash.remove(r.bubble);
      r.bubble = null;
    }
  }
  function setSticky(i, on) {
    const n = stickies.findIndex((s) => s.i === i);
    if (on && n < 0) {
      const m = group(...[[0, 0, 0.42], [0.3, 0.2, 0.2], [-0.32, 0.1, 0.22], [0.1, -0.33, 0.2], [-0.15, 0.32, 0.17]].map(([x, z, r]) => {
        const b = make(blobGeo, honeyMat, x, 0, z);
        b.scale.set(r, r * 0.4, r);
        return b;
      }));
      table.add(m);
      stickies.push({ i, m });
    } else if (!on && n >= 0) {
      table.remove(stickies[n].m);
      stickies.splice(n, 1);
    }
  }

  /* ---------- Where everything belongs, with no show ---------- */
  function rest(r, x) {
    r.action = x.out ? 'ghost' : x.place ? (x.place < 4 ? 'cheer' : 'idle') : x.down ? 'down' : x.nap ? 'sad' : 'idle';
    r.mood = x.out ? 'calm' : x.place ? (x.place < 4 ? 'joy' : 'sad') : x.nap ? 'sleep' : x.down ? 'dizzy' : x.stuck ? 'sad' : x.dir < 0 ? 'dizzy' : 'calm';
  }
  function snap(race) {
    const want = new Set(race.gravy.map((g) => key(g.lane, g.y)));
    for (const k of [...puddles.keys()]) if (!want.has(k)) clearSpill(...k.split(','));
    for (const g of race.gravy) if (!puddles.has(key(g.lane, g.y))) addPuddle(g);
    board = structuredClone(race.racers);
    ended = race.over;
    settled = race;
    const finalOrder = race.over ? ranking(race) : [];
    rushing = race.lap > 1 && !race.over;
    punch.speedGoal = 0;
    danger.value = null;
    pace = 1;
    race.racers.forEach((x, i) => {
      const r = racers[i];
      // When dinner is served, whoever got furthest still gets a cake to stand on.
      const place = x.place || (race.over && !x.out ? finalOrder.indexOf(i) + 1 : 0);
      r.live = !x.out && !place;
      r.air = false;
      r.root.visible = true;
      r.root.scale.setScalar(1);
      if (Boolean(x.out) !== r.ghost) r.setGhost(Boolean(x.out));
      r.scarf.mesh.visible = !x.out;
      setSticky(i, x.stuck > 0 && r.live);
      setWrap(i, x.wrap && r.live);
      r.pose.rotation.set(x.down && r.live ? -Math.PI / 2 : 0, 0, 0);
      r.lift = x.down && r.live ? 0.27 : 0;
      if (!x.out) r.root.rotation.set(0, x.place ? Math.PI : heading(x.dir), 0);
      r.cake = race.over && x.out ? finalOrder.indexOf(i) + 1 : 0; // ghosts get theirs too
      if (place) (r.root.position.copy(podiumSpot(place)), (r.root.rotation.y = Math.PI));
      else if (!x.out) r.root.position.copy(at(x.lane, x.y));
      rest(r, { ...x, place });
    });
  }

  function hop(r, to, ms, height, curve = smooth) {
    const from = r.root.position.clone();
    return tween(ms, (t) => {
      r.root.position.lerpVectors(from, to, curve(t));
      r.root.position.y = lerp(from.y, to.y, t) + Math.sin(t * Math.PI) * height;
    });
  }
  const say = (r, action, mood) => Object.assign(r, { action, mood });
  function bump(r) {
    const p = top(r, 0.45);
    r.kick(-9);
    sound('bonk');
    fx.spark(p, { color: '#fff2a8', count: 16, force: 4, life: 0.35 });
    pop(['BONK!', 'OOF!', 'BUMP!', 'HEY!'][Math.floor(Math.random() * 4)], p);
    if (r.who === 1) fx.drops(p, '#ffffff', 6, 5);
    hit(0.06);
  }
  // Close enough to see a face, with room above for whatever is about to happen to it.
  function closeUp(r, ms, { side = 0.9, height = 1.25, far = 3, look = 0.72, fov = 40 } = {}) {
    const p = r.root.position.clone();
    cut(() => V(p.x + side, height, p.z - far * tall()), V(p.x, look, p.z), { fov, ms, star: r, low: true });
  }
  /* ---------- Acting it out. Every act takes exactly as long as SHOW says. ---------- */
  const act = {
    async rush() {
      rushing = true;
      hooks.title('SUGAR RUSH!', 'Cards reshuffled. Last time through, and every dash goes 1 further!');
      sound('rush');
      punch.speedGoal = 1;
      punch.flash = 0.5;
      cheer(1);
      for (const r of racers) if (r.live) {
        r.kick(7);
        fx.spark(top(r, 0.6), { color: PARTY[r.index], count: 26, force: 6, life: 1 });
      }
      cut(() => V(0, 1.1, Math.min(...racers.filter((r) => r.live).map((r) => r.root.position.z), 0) - 4 * tall()), () => V(0, 0.6, 0), { fov: 55, ms: SHOW.rush });
      await wait(SHOW.rush);
      punch.speedGoal = 0;
    },
    async move(ev, r) {
      if (r.action === 'down') {
        // Flat on their back: a wriggle, one square.
        sound('step');
        r.mood = 'hurt';
        fx.puff(r.root.position.clone().setY(0.08), { count: 5, size: 0.16, force: 1.2 });
        await Promise.all([hop(r, at(ev.lane, ev.y), SHOW.move, 0.04), tween(SHOW.move, (t) => (r.pose.rotation.z = Math.sin(t * Math.PI * 4) * 0.22))]);
        r.pose.rotation.z = 0;
        return;
      }
      say(r, 'run', 'run');
      sound('step');
      await hop(r, at(ev.lane, ev.y), SHOW.move, 0.1, (t) => t);
      if (Math.abs(ev.lane - 2.5) > 2 && ev.lane >= 0 && ev.lane <= 5) r.mood = 'panic';
    },
    async shove(ev, r) {
      sound('bonk');
      say(r, r.action === 'down' ? 'down' : 'panic', 'panic');
      r.kick(-9);
      await hop(r, at(ev.lane, ev.y), SHOW.shove, 0.22);
    },
    // Run over: flat on the table, with footprints.
    async trample(ev, r) {
      setSticky(r.index, false);
      bump(r);
      const over = racers[ev.by];
      await Promise.all([act.topple(ev, r), hop(over, over.root.position.clone(), 620, 0.75)]);
    },
    // Already lying down: a boot off the nearest side, and then the fall.
    async kick(ev, r) {
      setSticky(r.index, false);
      const over = racers[ev.by];
      const dir = Math.sign(ev.lane - 2.5);
      say(r, 'panic', 'panic');
      await tween(380, (t) => (over.pose.rotation.x = -0.4 * Math.sin(t * Math.PI * 0.5)));
      over.pose.rotation.x = 0;
      over.kick(8);
      bump(r);
      r.air = true;
      await Promise.all([hop(r, at(ev.lane, ev.y), 620, 1.2), tween(620, (t) => {
        r.pose.rotation.x = (-Math.PI / 2) * (1 - t);
        r.pose.rotation.y = dir * Math.PI * 2 * t;
        r.lift = 0.27 * (1 - t);
      })]);
      r.pose.rotation.set(0, 0, 0);
      r.lift = 0;
    },
    // Knocked down when already down: over and over, off the nearest side.
    async roll(ev, r) {
      setSticky(r.index, false);
      const dir = Math.sign(ev.lane - 2.5);
      say(r, 'panic', 'panic');
      sound('wobble');
      pop('NOT AGAIN!', top(r, 0.7), '#ff8f6b');
      r.air = true;
      const from = r.root.position.clone();
      const to = at(ev.lane, ev.y);
      let puffs = 0;
      await tween(SHOW.roll, (t) => {
        const k = t * t * (3 - 2 * t);
        r.root.position.lerpVectors(from, to, k);
        r.pose.rotation.x = (-Math.PI / 2) * (1 - Math.max(0, t - 0.8) * 5); // and up on the very edge
        r.pose.rotation.y = dir * Math.PI * 2 * Math.max(1, Math.round(Math.abs(to.x - from.x) / 1.6)) * k;
        r.lift = 0.27 * (1 - Math.max(0, t - 0.8) * 5);
        if (t * 7 > puffs) (puffs++, fx.puff(r.root.position.clone().setY(0.08), { count: 3, size: 0.13, force: 1.2 }));
      });
      r.pose.rotation.set(0, 0, 0);
      r.lift = 0;
    },
    // A second wind: up, out of the honey, and round to face the finish.
    async recover(ev, r) {
      const was = board[ev.i];
      r.air = true;
      setSticky(r.index, false);
      sound('rush');
      r.kick(9);
      fx.ring(r.root.position, { color: '#7be08a', size: 1.8 });
      const from = r.root.rotation.y;
      await tween(760, (t) => {
        if (was.down) (r.pose.rotation.x = (-Math.PI / 2) * (1 - outBack(Math.min(1, t * 1.6)))), (r.lift = 0.27 * (1 - t) + Math.sin(t * Math.PI) * 0.4);
        if (was.dir < 0) r.root.rotation.y = lerp(from, heading(1) + Math.PI * 2, smooth(t));
      });
      r.pose.rotation.x = r.lift = 0;
      r.root.rotation.y = heading(1);
      say(r, 'idle', 'joy');
      r.air = false;
      pop('SECOND WIND!', top(r, 0.9), '#7be08a');
      await wait(SHOW.recover - 820);
    },
    async fall(ev, r) {
      r.live = false;
      r.air = true;
      setSticky(r.index, false);
      say(r, 'panic', 'panic');
      sound('wobble');
      cheer(0.9);
      setWrap(r.index, false);
      const from = r.root.position.clone();
      const side = Math.abs(from.x) > 2.9 ? Math.sign(from.x) : 0;
      const out = V(side * 1.35, 0, side ? 0 : 2);
      // Lean over the edge, arms going round and round, while the camera moves in.
      cut(() => V(from.x * (side ? 0.45 : 1) + (side ? 0 : 1.6), 1.35, from.z - 2.7 * tall()), () => r.root.position.clone().setY(r.root.position.y + 0.55), { fov: 36, ms: 960, star: r });
      await tween(900, (t) => {
        r.pose.rotation.z = side ? -side * (0.12 + t * 0.35 + Math.sin(t * 22) * 0.12) : 0;
        r.pose.rotation.x = side ? 0 : -(0.1 + Math.sin(t * 22) * 0.15);
      });
      sound('fall');
      pace = 0.35;
      // From the floor, looking up, in slow motion.
      cut(side ? V(side * 4.35, FLOOR + 1.35, from.z - 3.7) : V(from.x + 2.6, FLOOR + 1.5, from.z + 5.4), () => r.root.position.clone().setY(r.root.position.y + 0.55), { fov: 58, ms: 1750 });
      await tween(900, (t) => {
        r.root.position.set(from.x + out.x * t, from.y + Math.sin(Math.min(t * 1.6, 1) * Math.PI) * 0.5 + (FLOOR + 0.1) * t ** 2.4, from.z + out.z * t);
        r.pose.rotation.x = -t * Math.PI * 2.5;
      });
      pace = 1;
      sound('smash');
      const p = r.root.position.clone().setY(FLOOR + 0.35);
      const bits = [['#2f78c9', '#fff1d6', '#e8b23a'], ['#46a34a', '#d0703f', '#ff6fa3', '#4a2d20'], ['#ec4f93', '#dfe5ea', '#f3cb8a'], ['#ffc21a', '#ff7a1a', '#22335f', '#fff1d6'],
        ['#d9302c', '#58b7e8', '#ffd34d', '#46a34a', '#ec4f93'], ['#fbfaf4', '#58b7e8', '#ffffff'], ['#7440b0', '#2f7d3a', '#efe6d0'], ['#17a398', '#e8b23a', '#fff1d6'], ['#b06a30', '#fffaf2', '#d9302c'], ['#8d9bb8', '#1d1418', '#4a2d20'], ['#3f6b22', '#d3e36c', '#7a4522'], ['#f0641e', '#ffb35c', '#2f7d3a']][r.who];
      fx.shatter(p, bits, FLOOR + 0.06, 56);
      fx.puff(p, { color: '#d8c2a4', count: 22, size: 0.35, force: 4, life: 1.1 });
      fx.ring(p, { color: '#fff2c4', size: 2.6 });
      const mess = { 0: '#a8601f', 3: '#8fd6ff', 5: '#ffffff', 9: '#4a2d20', 10: '#b9d04a', 11: '#ff9a3d' }[r.who]; // tea, bathwater, milk, coffee, guacamole, soup
      if (mess) fx.drops(p, mess, 24, 6);
      sound(`voice${r.who}`);
      pop(['SMASH!', 'KRONK!', 'CLANG!', 'SQUEEEAK!', 'RATTLE!', 'SPLOSH!', 'SPLAT!', 'BRRRING!', 'SNAP!', 'CLONK!', 'SQUISH!', 'SPLODGE!'][r.who], p, '#ff5d5d');
      hit(0.4);
      punch.flash = 0.35;
      r.root.visible = false;
      applyEvent(board, ev);
      hooks.board(board);
      hooks.title('OUT!', `${r.name} is out of the race`, 'out');
      await wait(800);
      // And then the ghost gets up.
      r.setGhost(true);
      say(r, 'ghost', 'sad');
      r.pose.rotation.set(0, 0, 0);
      r.root.visible = true;
      sound('ghost');
      setTimeout(() => r.ghost && (r.mood = 'calm'), 2500);
      await wait(SHOW.fall - 2650);
      r.air = false;
    },
    async finish(ev, r) {
      r.live = false;
      sound('cheer');
      cheer(1);
      const p = r.root.position.clone();
      hooks.title(['FIRST!', 'SECOND!', 'THIRD!'][ev.place - 1] ?? 'FINISHED!', ev.last ? `${r.name}, the last one standing` : r.name);
      punch.flash = 0.7;
      sound('camera');
      say(r, 'cheer', 'joy');
      setSticky(r.index, false);
      setWrap(r.index, false);
      r.pose.rotation.set(0, 0, 0);
      r.lift = 0;
      r.root.rotation.y = Math.PI;
      cut(() => V(p.x * 0.4 + 1.6, 2.7, Math.min(p.z, r.root.position.z) - 3.5 * tall()), () => r.root.position.clone().setY(r.root.position.y * 0.8 + 0.95), { fov: 44, ms: SHOW.finish, star: r });
      for (const x of [-2.7, 2.7]) fx.confetti(V(x, 0.3, -LENGTH), ev.place === 1 ? 90 : 45, 8, 0.02, 6);
      pace = 0.4;
      await wait(560);
      pace = 1;
      r.air = true;
      await hop(r, podiumSpot(ev.place), 640, 1.5);
      r.air = false;
      r.kick(-8);
      fx.puff(podiumSpot(ev.place), { color: '#ffe3ec', count: 14, size: 0.2, force: 2.4 });
      sound('thud');
      await wait(SHOW.finish - 1250);
    },
    async topple(_ev, r) {
      sound('thud');
      say(r, 'down', 'hurt');
      await tween(560, (t) => {
        const k = Math.min(t * 1.5, 1);
        r.pose.rotation.x = (-Math.PI / 2) * k * k + (t > 0.66 ? Math.sin((t - 0.66) * 9) * 0.14 : 0);
        r.lift = 0.27 * k;
        if (k === 1 && !r.landed) {
          r.landed = true;
          r.kick(-6);
          hit(0.1, r.root.position);
          fx.puff(r.root.position.clone().setY(0.1), { count: 10, size: 0.2, force: 2.2 });
          pop('FLOP!', top(r, 0.5), '#ffffff');
        }
      });
      r.landed = false;
      r.mood = 'dizzy';
      await tween(SHOW.topple - 620, () => Math.random() < 0.25 && fx.spark(top(r, 0.7), { color: '#ffd34d', count: 1, force: 1.2, gravity: 0, life: 0.6 }));
    },
    async turn(ev, r) {
      sound('spin');
      say(r, r.action === 'down' ? 'down' : 'panic', 'dizzy');
      const to = heading(ev.dir);
      const from = r.root.rotation.y;
      await tween(700, (t) => (r.root.rotation.y = from + (to + Math.PI * 2 - from) * smooth(t)));
      r.root.rotation.y = to;
      pop(ev.dir < 0 ? 'WRONG WAY!' : 'RIGHT WAY!', top(r, 0.9), '#d2a8ff');
      await wait(SHOW.turn - 760);
    },
    async slip(ev, r) {
      sound('spin');
      clearSpill(ev.lane, ev.y);
      say(r, 'panic', 'panic');
      fx.drops(r.root.position.clone().setY(0.1), '#6b3410', 26, 5);
      pop('SPLOSH!', top(r, 0.6), '#d08a4a');
      const from = r.root.rotation.y;
      await tween(SHOW.slip, (t) => {
        r.root.rotation.y = from + Math.PI * 2 * smooth(t);
        r.pose.rotation.z = Math.sin(t * 30) * 0.25 * (1 - t);
      });
      r.root.rotation.y = from;
      r.pose.rotation.z = 0;
    },
    async spared(ev) {
      for (const { i, why } of ev.list) {
        racers[i].kick(6);
        pop({ honey: 'STUCK FAST!', down: 'STILL DOWN!', blocked: 'BLOCKED!' }[why], top(racers[i], 0.9), '#ffffff');
      }
      await wait(SHOW.spared);
    },
    async end(ev) {
      hooks.title('RACE OVER!', { three: 'Three racers have finished', last: 'Every place is taken', nobody: board.some((x) => x.place) ? 'Nobody is left on the table' : 'Everybody has fallen off the table', served: 'Dinner is served: no cards left' }[ev.why]);
      ended = true;
      sound('bell');
      cheer(1);
      await wait(SHOW.end);
    },
    async dud(_ev, r) {
      r.kick(5);
      pop('NOTHING!', top(r, 0.7), '#ffffff');
      await wait(SHOW.dud);
    },
    async fizzle(_ev, r) {
      sound('fizzle');
      fx.puff(top(r, 0.8), { count: 10, size: 0.16 });
      pop('PFFT!', top(r, 0.8), '#ffffff');
      await wait(SHOW.fizzle);
    },
    async nap(_ev, r) {
      closeUp(r, SHOW.nap, { side: 1, far: 3.2, look: 0.7, height: 1.1 });
      sound('yawn');
      say(r, r.action === 'down' ? 'down' : 'sad', 'sleep');
      await tween(560, (t) => (r.pose.rotation.z = Math.sin(t * Math.PI * 2) * 0.12));
      r.pose.rotation.z = 0;
      pop('Zzz…', top(r, 0.9), '#9fc4ff');
      sound('snore');
      await wait(SHOW.nap - 580);
    },
    async wake(_ev, r) {
      const flat = r.action === 'down';
      sound('snore');
      await wait(420);
      sound('pop');
      r.kick(14);
      say(r, flat ? 'down' : 'idle', 'panic');
      pop('HUH?!', top(r, 0.9), '#9fc4ff');
      await wait(SHOW.wake - 440);
    },
    // Turn to the nearest spoons and forks, wave, and turn back.
    async wave(_ev, r) {
      const flat = r.action === 'down';
      const s = r.root.position.x > 0 ? 1 : -1;
      const from = r.root.rotation.y;
      const side = s * Math.PI / 2;
      const to = flat ? from : side + Math.round((from - side) / (Math.PI * 2)) * Math.PI * 2; // the short way round
      closeUp(r, SHOW.wave, { side: s * 2.2, far: 2.1, look: 0.7, height: 1.2 });
      await tween(260, (t) => (r.root.rotation.y = lerp(from, to, smooth(t))));
      say(r, flat ? 'down' : 'cheer', 'joy');
      sound('cheer');
      cheer(1);
      fx.confetti(V(s * 2.8, 0.3, r.root.position.z), 24, 5, 0.02, 3);
      await wait(1000);
      say(r, flat ? 'down' : 'idle', 'smug');
      await tween(260, (t) => (r.root.rotation.y = lerp(to, from, smooth(t))));
      r.root.rotation.y = from;
      await wait(SHOW.wave - 1580);
    },
    async stuck(ev, r) {
      sound('squelch');
      say(r, 'run', 'run');
      const p = r.root.position.clone();
      await tween(SHOW.stuck, (t) => {
        r.root.position.z = p.z + Math.sin(t * Math.PI * 3) * 0.13 * (1 - t);
        r.pose.rotation.x = Math.sin(t * Math.PI * 3) * 0.22;
      });
      r.root.position.copy(p);
      r.pose.rotation.x = 0;
      pop(ev.left ? 'STUCK!' : 'POP!', top(r, 0.7), '#ffab0f');
      if (!ev.left) setSticky(r.index, false);
      say(r, 'idle', 'sad');
    },
    async bell() {
      const b = stage('bell');
      const clapper = part(b, 'clapper');
      const z = racers.reduce((s, r) => s + r.root.position.z, 0) / 4;
      sound('bell');
      hooks.pop('DING DONG!', 0.5, 0.17, '#ffd34d');
      racers.forEach((r) => r.live && r.kick(8));
      await tween(SHOW.bell, (t) => {
        b.position.set(0, 2.5 + (1 - outBack(Math.min(t * 3.5, 1))) * 4 + Math.max(0, t - 0.78) * 20, z);
        b.rotation.z = Math.sin(t * 22) * 0.6 * (1 - t * 0.7);
        clapper.rotation.z = -Math.sin(t * 22 - 0.9) * 0.5; // always a little late
      });
      b.leave();
    },
    async gravy(ev) {
      sound('splat');
      const g = addPuddle(ev);
      fx.drops(at(ev.lane, ev.y, 0.3), '#6b3410', 9, 3);
      room.wave(ev.lane - 2.5, -ev.y, 0.07);
      await tween(SHOW.gravy, (t) => g.scale.setScalar(Math.max(outBack(t), 0.01)));
    },
    async cork(ev, r) {
      setSticky(r.index, false);
      const flat = r.action === 'down' ? -Math.PI / 2 : 0; // they land the way they took off
      say(r, flat ? 'down' : 'panic', 'panic');
      const b = stage('bottle');
      const cork = part(b, 'cork');
      const from = r.root.position.clone();
      const base = from.clone().add(V(0.8, 0.12, 0.8)); // behind them, aimed at the finish
      cut(() => V(from.x + 2.5, 1.25, from.z - 2.9 * tall()), () => r.root.position.clone().setY(0.65 + r.root.position.y * 0.75), { fov: 50, ms: 1500, star: r, low: true });
      await tween(560, (t) => {
        b.position.copy(base).setY(base.y + (1 - outBack(Math.min(t * 1.8, 1))) * 3);
        b.rotation.set(-0.62, 0, 0.55 + Math.sin(t * 60) * 0.1 * t);
        b.scale.setScalar(1 + t * t * 0.1);
        cork.position.y = 1.19 + t * t * 0.07;
        r.pose.rotation.z = Math.sin(t * 60) * 0.08 * t;
      });
      sound('cork');
      pop('POP!', top(r, 0.9));
      hit(0.22, from);
      r.air = true;
      r.kick(20);
      const to = at(ev.lane, ev.y);
      punch.speedGoal = 0.8;
      const spray = b.localToWorld(V(0, 1.2, 0));
      scene.attach(cork); // they ride it
      cork.scale.setScalar(1.5);
      await Promise.all([hop(r, to, 840, 2.6, (t) => t), tween(840, (t) => {
        r.pose.rotation.x = flat + Math.PI * 2 * smooth(t);
        cork.position.copy(r.root.position).add(V(0, -0.12 - t * 0.25, 0.25 + t * 0.5));
        cork.rotation.x = t * 9;
        b.position.set(base.x, base.y, base.z + outBack(Math.min(1, t * 2)) * 0.5);
        b.scale.set(1.1 - Math.min(t * 3, 1) * 0.1, 1 - Math.sin(Math.min(t * 3, 1) * Math.PI) * 0.18, 1.1 - Math.min(t * 3, 1) * 0.1);
        fx.puff(top(r, 0.2), { color: '#fff6d8', count: 2, size: 0.16, force: 0.7, life: 0.6 });
        if (t < 0.5) fx.spark(spray, { color: '#ffe9a8', count: 3, force: 5, life: 0.6 });
      })]);
      punch.speedGoal = 0;
      r.pose.rotation.x = flat;
      r.pose.rotation.z = 0;
      r.air = false;
      scene.remove(cork);
      b.leave();
      land(r);
      await wait(300);
    },
    async sneeze(_ev, r) {
      const m = stage('mill');
      const head = part(m, 'top');
      const p = r.root.position.clone();
      const flat = r.action === 'down' ? -Math.PI / 2 : 0;
      say(r, flat ? 'down' : 'panic', 'dizzy');
      sound('grind');
      closeUp(r, 1350, { side: 1.2, far: 3.2, look: 0.95, height: 1.1 });
      m.scale.setScalar(0.72);
      await tween(780, (t) => {
        m.position.set(p.x - 0.12, 1.42 + (1 - outBack(Math.min(t * 2, 1))) * 3 + Math.max(0, t - 0.85) * 12, p.z - 0.1);
        m.rotation.z = 0.75 + Math.sin(t * 34) * 0.07;
        head.rotation.y = Math.sin(t * 17) * 1.3; // twist and back
        if (t < 0.85 && Math.random() < 0.6) fx.drops(V(p.x - 0.08, 1.12, p.z - 0.15), '#2b2024', 3, 1, 0.22);
      });
      m.leave();
      r.mood = 'hurt';
      sound('inhale');
      await tween(380, (t) => (r.pose.rotation.x = flat - 0.45 * smooth(t)));
      sound('sneeze');
      pop('ACHOO!', top(r, 0.9), '#c9f06a');
      hit(0.3, p);
      r.kick(-14);
      r.pose.rotation.x = flat + 0.35;
      fx.puff(V(p.x, 0.6, p.z - 0.5), { color: '#e8ffd0', count: 26, size: 0.28, force: 4 });
      punch.speedGoal = 0.7;
      await tween(SHOW.sneeze - 1160, (t) => (r.pose.rotation.x = flat + 0.35 * (1 - t)));
      punch.speedGoal = 0;
    },
    async swap(ev, r) {
      const o = racers[ev.j];
      const a = r.root.position.clone();
      const b = o.root.position.clone();
      const domes = [stage('dome'), stage('dome')];
      const mid = a.clone().add(b).multiplyScalar(0.5);
      const half = a.clone().sub(mid);
      const across = V(half.z, 0, -half.x).setLength(Math.min(half.length(), 1.1)); // close enough to stay on the table
      const span = half.length();
      pointAt(null);
      setSticky(ev.i, false);
      setSticky(ev.j, false);
      say(r, 'panic', 'panic');
      say(o, 'panic', 'panic');
      sound('whoosh');
      cut(() => V(mid.x + 1.4, 2.5 + span * 0.75, mid.z - (4 + span * 1.05) * tall()), mid.clone().setY(0.35), { fov: 44, ms: SHOW.swap, hard: false });
      await tween(420, (t) => [a, b].forEach((p, i) => domes[i].position.copy(p).setY((1 - t * t) * 5)));
      sound('clang');
      hit(0.12, a);
      for (const p of [a, b]) fx.puff(p.clone().setY(0.08), { count: 7, size: 0.16, force: 2 });
      r.root.visible = o.root.visible = r.scarf.mesh.visible = o.scarf.mesh.visible = false;
      sound('drumroll');
      // Squash on landing, then once and a half round each other, leaning into the bend.
      await tween(900, (t) => {
        const turn = smooth(clamp((t - 0.12) / 0.88, 0, 1)) * Math.PI * 3;
        const boing = Math.exp(-t * 9) * Math.sin(t * 40) * 0.16;
        domes.forEach((m, i) => {
          const s = i ? -1 : 1;
          m.position.copy(mid).addScaledVector(half, Math.cos(turn) * s).addScaledVector(across, Math.sin(turn) * s);
          m.position.y = 0.02 + (t > 0.12 ? Math.abs(Math.sin(t * 24 + i)) * 0.07 : 0);
          m.scale.set(1 + boing * 0.6, 1 - boing, 1 + boing * 0.6);
          m.rotation.z = Math.sin(turn) * 0.13 * s;
        });
      });
      r.root.position.copy(b);
      o.root.position.copy(a);
      r.root.visible = o.root.visible = r.scarf.mesh.visible = o.scarf.mesh.visible = true;
      say(r, 'cheer', 'joy');
      say(o, 'idle', 'sad');
      r.kick(10);
      o.kick(6);
      sound('tada');
      pop('TA-DA!', top(r, 1), '#b48cff');
      for (const p of [a, b]) fx.spark(p.clone().setY(0.5), { color: '#d9c2ff', count: 26, force: 5, life: 0.8 });
      await tween(SHOW.swap - 1320, (t) => domes.forEach((m) => {
        m.position.y = t * t * 7;
        m.rotation.x = 0.7 * t; // tipped back, to show who is there
      }));
      domes.forEach((m) => m.leave());
    },
    async honey(_ev, r) {
      const d = stage('dipper');
      const p = r.root.position;
      sound('squelch');
      say(r, 'panic', 'panic');
      closeUp(r, SHOW.honey, { far: 3.5, look: 0.98, height: 1.5 });
      await tween(SHOW.honey * 0.65, (t) => {
        d.position.set(p.x + Math.cos(t * 12) * 0.28, 1.62 + (1 - outBack(Math.min(1, t * 2.5))) * 3, p.z + Math.sin(t * 12) * 0.28);
        d.rotation.set(Math.sin(t * 12) * 0.22, 0, -0.35 - Math.cos(t * 12) * 0.22);
        if (t > 0.2 && Math.random() < 0.5) fx.drops(d.position.clone().setY(1.05), '#ffab0f', 1, 0.3, 0.7);
      });
      setSticky(r.index, true);
      r.kick(-8);
      say(r, 'idle', 'sad');
      pop('STICKY!', top(r, 0.9), '#ffab0f');
      await tween(SHOW.honey * 0.35, (t) => (d.position.y = 1.62 + t * t * 5));
      d.leave();
    },
    async wrap(_ev, r) {
      sound('whoosh');
      closeUp(r, SHOW.wrap + 100);
      setWrap(r.index, true);
      const { bubble } = r;
      if (r.action !== 'down') say(r, 'idle', 'joy');
      // Wound round and round, and pulled tight.
      await tween(560, (t) => {
        bubble.scale.setScalar(Math.max(0.01, outBack(t)));
        bubble.rotation.y = calm ? 0 : (1 - smooth(t)) * Math.PI * -3;
      });
      sound('pop');
      r.kick(-7);
      if (r.action !== 'down') r.mood = 'smug';
      pop('WRAPPED!', top(r, 1.35), '#8fdcff');
      fx.spark(top(r, 0.6), { color: '#d8f5ff', count: 14, force: 3, life: 0.6 });
      await tween(SHOW.wrap - 560, (t) => {
        const w = Math.sin(t * 26) * Math.exp(-t * 5) * 0.07;
        bubble.scale.set(1 + w, 1 - w, 1 + w);
      });
      bubble.scale.setScalar(1);
    },
    // The bubbles take the knock: they go off all over, and the racer rocks back up like a skittle.
    async popped(ev, r, race) {
      closeUp(r, SHOW.popped + 100);
      sound('bonk');
      r.kick(-9);
      hit(0.1);
      const { bubble } = r;
      const lying = r.pose.rotation.x;
      const over = racers.find((o) => o !== r && o.live && o.root.position.distanceTo(r.root.position) < 0.5);
      const next = race.events[race.events.indexOf(ev) + 1];
      // Whoever ran into it bounces off, towards the square they are shoved to next.
      if (over) hop(over, over.root.position.clone().lerp(next?.e === 'shove' ? at(next.lane, next.y) : over.root.position, 0.6), SHOW.popped, 1.7);
      [0, 70, 150, 220, 310, 400].forEach((ms) => setTimeout(() => sound('pop'), ms));
      pop('POP POP POP!', top(r, 1.35), '#8fdcff');
      let gone = 0;
      await tween(560, (t) => {
        r.pose.rotation.x = lying - Math.sin(t * Math.PI * 2) * 0.3 * (1 - t);
        bubble?.pop(t);
        const w = calm ? 0 : Math.sin(t * 60) * 0.025;
        bubble?.scale.set(1 + w, 1 - w, 1 + w);
        if (t * 9 > gone) (gone++, fx.drops(top(r, 0.7).add(V(Math.sin(gone * 2.4) * 0.6, Math.cos(gone * 1.7) * 0.4, -0.35)), '#d9f4ff', 3, 2.5, 0.45));
      });
      r.pose.rotation.x = lying;
      sound('pop');
      setWrap(r.index, false);
      fx.puff(top(r, 0.6), { color: '#e3f7ff', count: 10, size: 0.2, force: 2.4 });
      fx.drops(top(r, 1), '#ff5d7a', 5, 3, 0.5); // that was the ribbon
      r.kick(9);
      if (r.action !== 'down') say(r, 'cheer', 'joy');
      await wait(SHOW.popped - 560);
      if (r.action === 'cheer') r.action = 'idle';
    },
    // In from the side, a deep breath, and HONK. They always turn round next, so the camera stays for that.
    async horn(_ev, r) {
      const h = stage('horn');
      const bulb = part(h, 'bulb');
      const p = r.root.position.clone();
      const s = p.x > 0 ? -1 : 1;
      const waveMat = new THREE.MeshBasicMaterial({ color: '#fff1b8', transparent: true, depthWrite: false });
      const waves = [0, 1].map(() => make(toot, waveMat));
      waves.forEach((w) => (w.castShadow = false));
      h.add(...waves);
      h.rotation.y = Math.atan2(-s, -0.45); // from just behind, so that we look into it
      h.scale.setScalar(0.8);
      closeUp(r, SHOW.horn + SHOW.turn, { side: s * 0.5, far: 3.6, height: 1.3, look: 0.85 });
      const place = (x) => h.position.set(p.x + s * x, 0.8, p.z + 0.42);
      waves.forEach((w) => (w.visible = false));
      await tween(400, (t) => {
        const breath = smooth(clamp(t * 2 - 1, 0, 1));
        place(1.16 + (1 - outBack(Math.min(1, t * 2))) * 2.5 + breath * 0.14);
        bulb.scale.set(1 + breath * 0.22, 1 + breath * 0.22, 1 + breath * 0.1);
      });
      sound('honk');
      pop('HOOOONK!', V(p.x, 2, p.z), '#ffd34d');
      hit(0.12);
      r.kick(16);
      r.mood = 'panic';
      r.action = r.action === 'down' ? 'down' : 'panic';
      r.air = true;
      await tween(SHOW.horn - 400, (t) => {
        const blast = Math.max(0, 1 - t * 1.5);
        place(1.16 - Math.sin(Math.min(1, t * 3) * Math.PI) * 0.2 + Math.max(0, t - 0.75) * 14);
        h.scale.set(0.8 + blast * (0.12 + Math.sin(t * 50) * 0.04), 0.8 + blast * (0.12 - Math.sin(t * 50) * 0.04), 0.8 + blast * 0.08);
        bulb.scale.set(1 - blast * 0.2, 1 - blast * 0.5, 1);
        r.root.position.set(p.x - s * Math.sin(t * Math.PI) * 0.12, p.y + Math.sin(Math.min(1, t * 1.25) * Math.PI) * 0.42, p.z);
        waves.forEach((w, i) => {
          const k = clamp(t * 2.2 - i * 0.35, 0, 1);
          w.visible = k > 0 && k < 1;
          w.position.set(0.055, 0, 0.65 + k * 0.75);
          w.scale.setScalar(0.8 + k * 1.3);
        });
        waveMat.opacity = Math.max(0, 0.9 - t * 1.5);
      });
      r.root.position.copy(p);
      r.air = false;
      waveMat.dispose();
      h.leave();
    },
    // Back in the spotlight: a bow, and roses.
    async encore(ev, r) {
      if (!r) {
        sound('fizzle');
        hooks.pop('NOTHING TO REPEAT!', 0.5, 0.28, '#ffd34d');
        return wait(SHOW.encore);
      }
      sound('cheer');
      cheer(1);
      const p = r.root.position.clone();
      const up = r.action !== 'down';
      const light = group(new THREE.Mesh(beam, beamMat), new THREE.Mesh(lit, litMat));
      light.position.copy(p).setY(0.03);
      scene.add(light);
      closeUp(r, SHOW.encore, { far: 3.9, look: 0.85, height: 1.5, side: 0.7 });
      hooks.pop('ENCORE!', 0.5, 0.24, '#ffd34d');
      if (up) say(r, 'cheer', 'joy');
      r.kick(8);
      const roses = [[-0.95, -0.2], [0.95, -0.3], [-0.7, -0.75], [0.6, -0.85]].map(([x, z], i) => Object.assign(stage('rose'), { to: V(p.x + x, 0.06, p.z + z), wait: 0.08 + i * 0.09, lie: 2 + i * 1.9 }));
      await tween(SHOW.encore, (t) => {
        light.scale.set(Math.min(1, t * 9) * (1 - Math.max(0, t - 0.92) * 12), 1, Math.min(1, t * 9));
        for (const f of roses) {
          const k = clamp((t - f.wait) / 0.32, 0, 1);
          f.visible = k > 0;
          f.position.set(lerp(p.x + (f.to.x - p.x) * 3.2, f.to.x, k), 0.06 + Math.sin(k * Math.PI) * 1.1 + (1 - k) * 0.8, lerp(p.z - 3, f.to.z, k));
          f.rotation.set(Math.PI / 2 - (1 - k) * 7, 0, f.lie);
          f.scale.setScalar(0.72 - Math.max(0, t - 0.93) * 10);
        }
        const bow = clamp((t - 0.42) / 0.45, 0, 1);
        if (up && bow > 0) {
          if (r.action === 'cheer') say(r, 'idle', 'smug');
          r.pose.rotation.x = Math.sin(bow * Math.PI) * 0.6;
        }
      });
      if (up) r.pose.rotation.x = 0;
      scene.remove(light);
      roses.forEach((f) => f.leave());
    },
    // From the finish to the far end, over everybody in the lane.
    async baguette(ev) {
      const b = stage('baguette');
      const x = ev.lane - 2.5;
      const [from, to] = [-LENGTH - 1.2, 3.4];
      const near = Math.max(-LENGTH, Math.min(...racers.filter((r) => r.live && Math.abs(r.root.position.x - x) < 0.5).map((r) => r.root.position.z)));
      racers.forEach((r) => r.live && r.action !== 'down' && Math.abs(r.root.position.x - x) < 0.5 && say(r, 'panic', 'panic'));
      sound('whirl');
      cut(() => V(x + 1.8, 2.5 * Math.sqrt(tall()), near - 4.2 * tall()), () => V(x, 0.4, near), { fov: 50, ms: 1900, hard: false });
      const left = new Set(ev.hits);
      let bounce = -1;
      await tween(1700, (t) => {
        const z = lerp(from, to, t);
        const jump = clamp((t - bounce) * 6, 0, 1); // over whoever it has just hit
        b.position.set(x, 0.2 + Math.abs(Math.sin(t * 22)) * 0.05 + Math.sin(jump * Math.PI) * 0.75, z);
        b.rotation.x = t * 26;
        if (Math.random() < 0.5) fx.puff(V(x, 0.08, z), { color: '#e9c98f', count: 2, size: 0.12, force: 1 });
        for (const i of [...left]) if (z > racers[i].root.position.z - 0.3) {
          left.delete(i);
          bump(racers[i]);
          bounce = t;
          fx.drops(V(x, 0.4, z), '#d9a050', 8, 4, 0.35); // crumbs
          act.topple({}, racers[i]);
        }
      });
      const p = b.position.clone();
      tween(500, (t) => {
        b.position.set(p.x, p.y + Math.sin(t * Math.PI * 0.6) * 0.6 - t * t * 4, p.z + t * 2.4);
        b.rotation.x += 0.3;
        if (t === 1) b.leave();
      });
      await wait(SHOW.baguette - 1720);
    },
    async lazy(ev) {
      const live = racers.filter((r, i) => r.live && ev.to[i]);
      live.forEach((r) => (setSticky(r.index, false), say(r, 'panic', 'dizzy'), (r.air = true)));
      const from = live.map((r) => r.root.position.clone());
      const to = live.map((r) => at(ev.to[r.index].lane, ev.to[r.index].y));
      const z = from.reduce((s, p) => s + p.z, 0) / Math.max(1, from.length);
      // Everybody hops on, spread out in the order they already stand in.
      const angle = from.map((p) => Math.atan2(p.z - z, p.x || 0.01));
      const order = [...angle].sort((a, b) => a - b);
      const start = Math.atan2(angle.reduce((s, a, i) => s + Math.sin(a - (order.indexOf(a) / live.length) * Math.PI * 2), 0), angle.reduce((s, a) => s + Math.cos(a - (order.indexOf(a) / live.length) * Math.PI * 2), 0));
      const plate = stage('platter');
      const seatAt = (i, turn) => {
        const a = start + (order.indexOf(angle[i]) / live.length) * Math.PI * 2 + turn;
        return V(Math.cos(a) * 1.95, 0.16, z + Math.sin(a) * 1.95);
      };
      sound('whirl');
      hooks.pop('WHEEEEE!', 0.5, 0.28, '#58c4ff');
      cut(() => V(0.4, 4.6 * Math.sqrt(tall()), z - 5.4 * tall()), V(0, 0.2, z), { fov: 46, ms: SHOW.lazy - 150, hard: false });
      // On, once and a half round, which is what swaps left and right, and off again.
      await tween(SHOW.lazy, (t) => {
        const on = clamp(t / 0.22, 0, 1);
        const off = clamp((t - 0.76) / 0.24, 0, 1);
        const turn = smooth(clamp((t - 0.14) / 0.66, 0, 1)) * Math.PI * 3;
        plate.position.set(0, 0.03, z);
        plate.rotation.y = -turn;
        plate.scale.setScalar(Math.max(0.01, outBack(Math.min(1, on * 1.4)) * (1 - off ** 3)));
        const lean = Math.sin(clamp((t - 0.14) / 0.66, 0, 1) * Math.PI);
        live.forEach((r, i) => {
          const p = r.root.position.copy(seatAt(i, turn));
          if (on < 1) p.lerpVectors(from[i], p, smooth(on)).add(V(0, Math.sin(on * Math.PI) * 0.8, 0));
          if (off > 0) p.lerp(to[i], smooth(off)).add(V(0, Math.sin(off * Math.PI) * 0.8, 0));
          r.pose.rotation.y = -turn - smooth(off) * Math.PI;
          if (r.action !== 'down') r.pose.rotation.z = lean * 0.22;
        });
      });
      live.forEach((r, i) => {
        r.pose.rotation.y = r.pose.rotation.z = 0;
        r.air = false;
        r.root.position.copy(to[i]);
        r.kick(-7);
      });
      plate.leave();
    },
    async yank(ev) {
      sound('rip');
      hooks.pop('YOINK!', 0.5, 0.3, '#ff5d7a');
      punch.speedGoal = 0.6;
      room.wave(0, 2, 0.75, 15, 0.75, 1);
      hit(0.25);
      const { cloth } = room;
      const z = cloth.position.z;
      racers.forEach((r) => r.live && say(r, r.action === 'down' ? 'down' : 'panic', 'panic'));
      ev.hits.forEach((i, n) => setTimeout(() => act.topple({}, racers[i]), 260 + n * 90));
      await tween(1200, (t) => (cloth.position.z = z - Math.sin(Math.min(t * 1.6, 1) * Math.PI) * 1.5));
      cloth.position.z = z;
      punch.speedGoal = 0;
      await wait(SHOW.yank - 1220);
    },
    async tilt(ev, _r, race) {
      const fist = stage('fist');
      fist.traverse((o) => o.material?.name === 'sleeve' && o.material.color.set(PARTY[(race.card.seat ?? 0) % PARTY.length]));
      const z = racers.filter((r) => r.live).reduce((s, r, _i, l) => s + r.root.position.z / l.length, 0);
      sound('whoosh');
      await tween(330, (t) => fist.position.set(-ev.d * 2.6, 0.7 + (1 - t * t * t) * 6, z));
      fx.puff(V(-ev.d * 2.6, 0.1, z), { count: 24, size: 0.35, force: 5, life: 0.9 });
      fx.ring(V(-ev.d * 2.6, 0.05, z), { size: 5, life: 0.7 });
      pop('THUMP!', V(-ev.d * 1.3, 0, z - 1.6), '#ff5d5d');
      tween(500, (t) => {
        const flat = Math.exp(-t * 7) * Math.cos(t * 20) * 0.28;
        fist.scale.set(1 + flat * 0.6, 1 - flat, 1 + flat * 0.6);
        fist.position.y = 0.7 - flat * 0.6 + Math.max(0, t - 0.4) * 11;
        if (t === 1) fist.leave();
      });
      room.wave(-ev.d * 2.6, z, 0.6, 9);
      sound('thump');
      hit(0.5);
      cheer(0.8);
      racers.forEach((r) => r.live && (r.kick(9), r.action !== 'down' && say(r, 'panic', 'panic')));
      const slides = race.events.filter((e) => e.e === 'slide');
      tween(900, (t) => (table.rotation.z = -ev.d * Math.sin(t * Math.PI) * 0.11));
      await Promise.all([...slides.map((s) => hop(racers[s.i], at(s.lane, s.y), 480, 0.35)), wait(SHOW.tilt - 330)]);
    },
    async cat(ev) {
      const target = at(ev.lane, ev.y, 0.5);
      danger.value = V(8, 1.4, target.z);
      racers.forEach((r) => r.live && r.action !== 'down' && say(r, 'panic', 'panic'));
      sound('meow');
      room.crowd.duck = 1.8;
      const { root, head, armL, pawL, lids, tail } = cat;
      root.visible = true;
      armL.scale.z = pawL.scale.z = 1;
      cut(() => V(target.x - 2.4, 1.5 * Math.sqrt(tall()), target.z - 2.9 * tall()), () => V(3.6, 1.25, target.z), { fov: 54, ms: 1500, hard: false });
      await tween(620, (t) => {
        root.position.set(8.4, lerp(-7, -1.55, outBack(t)), target.z);
        tail.rotation.z = Math.sin(t * 9) * 0.4;
        lids.forEach((l) => (l.rotation.x = 0.1));
      });
      // Winds up, thinks about it, and swats.
      await tween(430, (t) => {
        armL.rotation.set(-0.9 * smooth(t), 0, 0);
        head.rotation.set(0.1, 0, Math.sin(t * Math.PI) * 0.25);
        lids.forEach((l) => (l.rotation.x = 0.1 + t * 0.4));
      });
      const reach = Math.max(1, (8 - target.x) / 1.26);
      await tween(200, (t) => {
        armL.scale.z = lerp(1, reach, t * t);
        pawL.scale.z = 1 / armL.scale.z;
        armL.rotation.x = -0.9 * (1 - t);
      });
      sound('bonk');
      pop('SWAT!', target, '#c9f043');
      hit(0.3, target);
      fx.spark(target, { color: '#ffffff', count: 26, force: 6, life: 0.5 });
      tween(1200, (t) => {
        armL.scale.z = lerp(reach, 1, smooth(Math.min(1, t * 2)));
        pawL.scale.z = 1 / armL.scale.z;
        lids.forEach((l) => (l.rotation.x = 0.9 - t * 0.4)); // very pleased
        root.position.y = lerp(-1.55, -7, Math.max(0, t * 2 - 1) ** 2);
        if (t === 1) root.visible = false;
      });
      danger.value = null;
      await wait(SHOW.cat - 1250);
    },
  };
  function land(r) {
    sound('thud');
    r.kick(-12);
    hit(0.16, r.root.position);
    fx.puff(r.root.position.clone().setY(0.08), { count: 14, size: 0.22, force: 3 });
    fx.ring(r.root.position, { size: 1.7 });
    if (r.action !== 'down') r.action = 'idle';
  }

  async function perform(race) {
    const events = [...race.events];
    if (events[0]?.e === 'rush') {
      const ev = events.shift(); // the reshuffle comes before the card
      hooks.card(null, race, board);
      hooks.event(ev, race, board);
      await act.rush(ev);
    }
    hooks.card(race.card, race, board);
    const target = { cat: events[0]?.i, rocket: events[0]?.i, encore: events[0]?.i, trade: events[0]?.i }[race.card?.k] ?? race.card?.r;
    pointAt(target);
    if (racers[target]?.live) racers[target].kick(5);
    await wait(revealTime(race.card));
    for (const [n, ev] of events.entries()) {
      const r = racers[ev.i];
      if (ev.e in HIGHLIGHTS) marks.push({ ...ev, t: performance.now() });
      hooks.event(ev, race, board);
      await act[ev.e]?.(ev, r, race);
      applyEvent(board, ev);
      hooks.board(board);
      const next = events[n + 1];
      if (r?.live && r.action === 'run' && !(next?.e === 'move' && next.i === ev.i)) r.action = 'idle';
      if (r?.live && ev.e === 'shove' && next?.i !== ev.i) r.action = 'idle';
      for (const p of ev.pushed ?? []) if (racers[p.i].live) racers[p.i].action = 'idle';
    }
    pointAt(null);
    snap(race);
  }

  /* ---------- The winner's show: a replay, and then a tour of the room ---------- */
  const HIGHLIGHTS = { kick: 5, roll: 4, fall: 3, cork: 2, trample: 1, finish: 0 };
  const TAIL = { kick: 2900, roll: 3300, fall: 1850, cork: 1500, trample: 1500, finish: 1250 };
  let tape = []; // where everybody was, 30 times a second, while cards were played
  let marks = []; // what happened when
  let settled = null; // the race as it stands, to go back to after a replay
  let rolling = false;
  let showing = 0;
  function film(now) {
    if (mode !== 'race' || !working || now - (tape.at(-1)?.t ?? 0) < 32) return;
    tape.push({ t: now, all: racers.map((r) => ({
      at: r.root.position.toArray(), turn: r.root.rotation.toArray(), pose: r.pose.rotation.toArray(), size: r.root.scale.x,
      seen: r.root.visible, ghost: r.ghost, still: { lift: r.lift, live: r.live, air: r.air, action: r.action, mood: r.mood },
    })) });
  }
  function show(frame) {
    racers.forEach((r, i) => {
      const f = frame.all[i];
      if (r.ghost !== f.ghost) r.setGhost(f.ghost);
      r.root.position.fromArray(f.at);
      r.root.rotation.fromArray(f.turn);
      r.pose.rotation.fromArray(f.pose);
      r.root.scale.setScalar(f.size);
      r.root.visible = f.seen;
      r.scarf.mesh.visible = f.seen && !f.ghost;
      Object.assign(r, f.still);
    });
  }
  function endShow() {
    showing++;
    shot = null;
    if (!rolling) return;
    rolling = false;
    hooks.replay(null);
    snap(settled);
  }
  // The two wildest moments, in order, and then whoever ran over the line first.
  function highlights() {
    const best = [];
    for (const m of marks.filter((m) => m.e !== 'finish').sort((a, b) => HIGHLIGHTS[b.e] - HIGHLIGHTS[a.e] || b.t - a.t)) if (best.length < 2 && best.every((o) => Math.abs(o.t - m.t) > 4500)) best.push(m);
    const win = marks.find((m) => m.e === 'finish' && m.place === 1 && !m.last);
    return [...best.sort((a, b) => a.t - b.t), ...(win ? [win] : [])]
      .map((m) => ({ ...m, frames: tape.filter((f) => f.t > m.t - (m.e === 'finish' ? 1700 : 1100) && f.t < m.t + TAIL[m.e]) }))
      .filter((m) => m.frames.length > 15);
  }
  async function showcase(replay) {
    endShow();
    const me = showing;
    const on = () => me === showing && mode === 'podium';
    for (const [n, m] of replay ? highlights().entries() : []) {
      const r = racers[m.i];
      const { frames } = m;
      const from = new THREE.Vector3(...frames[0].all[m.i].at);
      const inward = from.x > 0 ? -1 : 1;
      const ms = (frames.at(-1).t - frames[0].t) * 1.3;
      rolling = true;
      show(frames[0]);
      hooks.replay(m);
      sound('whoosh');
      const begin = performance.now();
      const turn = () => (calm ? 0.5 : (performance.now() - begin) / ms);
      // From behind and inside, so that a fall goes away from the camera and a finish runs at the cakes.
      cut(() => V(from.x + inward * (2.6 - turn() * 1.8), 1.35 + turn() * 0.9, (m.e === 'finish' ? r.root.position.z : from.z) + (2.4 + n * 0.2) * Math.sqrt(tall())), () => r.root.position.clone().setY(Math.max(-1.2, r.root.position.y) + 0.55), { fov: 46, ms: ms + 200, star: r });
      await tween(ms, (t) => {
        if (!on()) return;
        const now = lerp(frames[0].t, frames.at(-1).t, t);
        show(frames.find((f) => f.t >= now) ?? frames.at(-1));
      });
      if (!on()) return;
    }
    if (rolling) {
      rolling = false;
      hooks.replay(null);
      snap(settled);
      shot = null;
      cheer(1);
    }
    if (calm) return;
    const champion = podiumSpot(1);
    const far = Math.sqrt(tall());
    const tour = [
      [6000, (t) => V(champion.x + Math.sin(t * 2.2 - 1.1) * 3.1 * far, champion.y + 1.25, champion.z - Math.cos(t * 2.2 - 1.1) * 3.1 * far), () => V(champion.x, champion.y + 0.55, champion.z)],
      [6500, (t) => V(1.6 - t * 2.4, 1.5 + Math.sin(t * Math.PI) * 1.6, lerp(3.5, PODIUM_Z + 4.6 * far, smooth(t))), () => V(0, 0.9, PODIUM_Z)],
      [5500, (t) => V(-0.6, 1.9, lerp(-2, -8, t)), (t) => V(5.6, 0.6, lerp(-3.5, -9.5, t))],
      [6500, (t) => V(Math.sin(t * 1.6 - 0.8) * 8, 6.2, 2.5), () => V(0, 0.2, -7)],
    ];
    await wait(3200);
    while (on()) for (const [ms, eye, look] of tour) {
      const begin = performance.now();
      const t = () => clamp((performance.now() - begin) / ms, 0, 1);
      cut(() => eye(t()), () => look(t()), { fov: 44, ms });
      await wait(ms);
      if (!on()) return;
      shot = null; // back to the cakes for a while
      await wait(3600);
      if (!on()) return;
    }
  }

  /* ---------- Entrances ---------- */
  let introduced = 0;
  async function intro(number) {
    if (introduced === number) return;
    introduced = number;
    const mine = () => {
      const ok = introduced === number && mode === 'race' && seq === 0 && !working;
      if (!ok) racers.forEach((r) => ((r.root.visible = true), (r.scarf.mesh.visible = !r.ghost)));
      return ok;
    };
    const entrances = number === 1; // after that, everyone knows who they are
    if (entrances) racers.forEach((r) => (r.root.visible = r.scarf.mesh.visible = false));
    hooks.start(number);
    hooks.title(['Race one', 'Race two', 'Race three'][number - 1], ['A civilised supper', 'A storm rolls in', 'Midnight disco: everything pays double!'][number - 1], 'long');
    cut(() => V(Math.sin(performance.now() / 900) * 4, 5.5, -15), V(0, 0.4, -4), { fov: 50, ms: TITLE[number - 1] });
    await wait(TITLE[number - 1]);
    for (const [i, r] of entrances ? racers.entries() : []) {
      if (!mine()) return;
      const x = r.root.position.x;
      r.root.visible = r.scarf.mesh.visible = true;
      r.air = true;
      say(r, 'panic', 'joy');
      cut(() => V(x + 0.9 - (i % 2) * 1.8, 0.75, -2.7 * tall()), () => V(x, 0.7 + r.root.position.y * 0.4, 0), { fov: 40, ms: ENTRANCE + 40, star: r });
      hooks.name(i);
      sound('whoosh');
      await tween(330, (t) => (r.root.position.y = 6 * (1 - t * t)));
      r.air = false;
      land(r);
      sound(`voice${r.who}`);
      say(r, 'taunt', 'smug');
      cheer(0.8);
      await wait(ENTRANCE - 330);
      say(r, 'idle', 'calm');
    }
    for (const n of ['3', '2', '1']) {
      if (!mine()) return;
      hooks.count(n);
      sound('tick');
      racers.forEach((r) => (r.kick(5), say(r, 'idle', 'run')));
      await wait(700);
    }
    if (!mine()) return;
    hooks.count('GO!');
    sound('go');
    punch.flash = 0.5;
    cheer(1);
    hit(0.2);
  }

  let raceNo = 0;
  let seq = -1;
  let queue = [];
  let working = null;
  let latest = -1; // the newest step handed to work(), which may still be on its way
  async function work() {
    while (queue.length) {
      const next = queue.shift();
      if (next.seq !== seq + 1 || queue.length > 1) snap(next); // fell behind, so catch up
      else {
        if (seq === 0) racers.forEach((r) => (r.root.visible = r.scarf.mesh.visible = true));
        try {
          await perform(next);
        } catch (err) {
          console.error(err);
          snap(next); // one bad card must not stop the show
        }
      }
      seq = next.seq;
      hooks.done(next);
    }
    working = null;
  }

  room.onThunder = () => {
    sound('thunder');
    punch.flash = 0.12;
    racers.forEach((r) => r.live && r.action === 'idle' && (r.kick(4), (r.mood = 'panic'), setTimeout(() => r.action === 'idle' && (r.mood = 'calm'), 900)));
  };
  // Meet every prop now, so that none of them makes the race stutter.
  props.traverse((o) => (o.frustumCulled = false));
  scene.add(props);
  draw();
  scene.remove(props);
  props.traverse((o) => (o.frustumCulled = true));
  ready = true;
  renderer.setAnimationLoop(frame);

  return {
    seat(next) {
      if (next.some((who, i) => racers[i].who !== who)) seat(next);
    },
    setMode(m) {
      if (m !== mode) endShow();
      mode = m;
      partying = m === 'podium';
      if (m !== 'line') focus = null;
    },
    setTheme: (n) => room.setTheme(n),
    intro,
    focus(i) {
      if (focus === i || mode !== 'line') return;
      racers.forEach((r, n) => say(r, n === i ? 'taunt' : 'idle', n === i ? 'smug' : 'calm'));
      if (i !== null) {
        racers[i].kick(8);
        sound(`voice${racers[i].who}`);
      }
      focus = i;
    },
    get busy() {
      return Boolean(working);
    },
    // Tell it the latest race. Resolves when it has been shown.
    async sync(number, race) {
      if (number !== raceNo || race.seq < seq) {
        queue = [];
        if (working) await working;
        endShow();
        tape = [];
        marks = [];
        raceNo = number;
        seq = latest = race.seq;
        snap(race);
        hooks.done(race);
      } else if (race.seq > (working ? latest : seq)) {
        queue.push(race);
        latest = race.seq;
        working ??= work();
      }
      if (working) await working;
    },
    // A new table starts from nothing.
    reset() {
      endShow();
      tape = [];
      marks = [];
      introduced = raceNo = 0;
      seq = latest = -1;
      queue = [];
      pointAt(null);
      board = [];
      racers.forEach((r, i) => {
        r.setGhost(false);
        r.root.visible = true;
        r.live = true;
        r.air = false;
        r.lift = 0;
        r.pose.rotation.set(0, 0, 0);
        r.root.rotation.set(0, Math.PI, 0);
        r.root.position.copy(at(i + 1, 0));
        say(r, 'idle', 'calm');
      });
    },
    party() {
      for (let i = 0; i < 6; i++) setTimeout(() => (fx.confetti(V((i % 2 ? 1 : -1) * 2.6, 0.5, PODIUM_Z), 60, 8, 0.02, 6), sound('camera')), i * 260);
      sound('cheer');
      cheer(1);
    },
    showcase,
    get canReplay() {
      return highlights().length > 0;
    },
    asTv(part) {
      if (tv === part) return;
      tv = part;
      applyQuality();
    },
    zoom() {
      zoomed = !zoomed;
      shot = null;
      return zoomed;
    },
    stats: () => ({ quality, calls: renderer.info.render.calls, triangles: renderer.info.render.triangles }),
  };
}
