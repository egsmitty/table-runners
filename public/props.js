// The props, modelled in Blender by art/build_props.py. Everything on stage is a copy that shares one set of shapes and paint.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

let library = null;
export async function loadProps() {
  library ??= (await new GLTFLoader().loadAsync('/models/props.glb')).scene;
  const painted = new Set();
  library.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = o.receiveShadow = o.material.name !== 'film';
    if (painted.has(o.material)) return;
    painted.add(o.material);
    if (o.material.name === 'film') clearFilm(o.material);
    else o.material.shadowSide = THREE.DoubleSide;
  });
  return library;
}

// See-through where you look straight at it and bright at the rim, so every bubble shows and the racer inside does too.
function clearFilm(m) {
  Object.assign(m, { transparent: true, depthWrite: false, opacity: 1 });
  m.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `
      float rim = 1. - abs(dot(normal, normalize(vViewPosition)));
      outgoingLight += vec3(.55, .8, .95) * rim * .45;
      diffuseColor.a = clamp(.07 + rim * rim * .85 + dot(reflectedLight.directSpecular + reflectedLight.indirectSpecular, vec3(.33)) * .8, 0., .9);
      #include <opaque_fragment>`);
  };
}

export function prop(name) {
  const p = library.getObjectByName(name).clone(true);
  p.position.set(0, 0, 0);
  return p;
}

// Bubble wrap comes with pop(k): 0 is whole, 1 is every bubble gone.
export function bubbleWrap() {
  const p = prop('wrap');
  p.traverse((o) => {
    if (o.material?.name !== 'film') return;
    const { geometry } = o;
    const { count } = geometry.index;
    p.pop = (k) => {
      if (o.geometry === geometry) {
        o.geometry = new THREE.BufferGeometry().setIndex(geometry.index); // the same buffers, shown in part
        Object.assign(o.geometry, { attributes: geometry.attributes, boundingSphere: geometry.boundingSphere });
      }
      o.geometry.setDrawRange(0, count - 3 * 24 * Math.round((p.userData.bubbles / 24) * k));
    };
  });
  return p;
}
