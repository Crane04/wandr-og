import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';

// Customers are the football game's footballer and the fight game's James (both Mixamo rigs,
// same bone names), each in their own clothes colour. Loaded once; every customer is a clone.

const BODIES = [
  { id: 'footballer', url: '/models/people/footballer.glb', lightOnly: true },   // white kit: only light cloth is repainted
  { id: 'james', url: '/models/people/james.glb', lightOnly: false },
];
// what each pose plays; a name list is tried in order, first in the body's own file, then James's
const CLIPS = {
  idle: ['getup'], wave: ['getup'], run: ['run'], walk: ['walk'], sit: ['crouch'], cheer: ['victory'],
};
// poses that hold one frame (fraction of the clip): the get-up clip ends on a relaxed neutral stand,
// unlike James's fighting idle
const HOLD = { idle: 0.96, wave: 0.96 };
const CLOTHES = [0xe84a5f, 0x2a9d8f, 0xf4a261, 0x5b6cff, 0x8ac926, 0xff7bac, 0x222831, 0x9b5de5, 0x00bbf9, 0xfee440, 0xf15bb5, 0x3a86ff, 0xc1121f, 0x6a994e];

// Repaints the clothes and leaves skin as it is (the same shader the football kits use).
function clothesMaterial(material, tint, lightOnly) {
  const m = material.clone();
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uTint = { value: new THREE.Color(tint) };
    shader.uniforms.uLightOnly = { value: lightOnly ? 1 : 0 };
    shader.fragmentShader = 'uniform vec3 uTint;\nuniform float uLightOnly;\n' + shader.fragmentShader.replace(
      '#include <map_fragment>',
      `#include <map_fragment>
      vec3 sc = pow(max(diffuseColor.rgb, vec3(0.0)), vec3(1.0 / 2.2));
      float hi = max(sc.r, max(sc.g, sc.b)), lo = min(sc.r, min(sc.g, sc.b));
      float sat = (hi - lo) / max(hi, 0.001);
      float skin = step(sc.b, sc.g) * step(sc.g, sc.r) * smoothstep(0.12, 0.22, sat)
        * (1.0 - smoothstep(0.62, 0.75, sat)) * smoothstep(0.18, 0.3, hi) * smoothstep(0.02, 0.06, sc.r - sc.g);
      float lum = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
      float keep = max(skin, uLightOnly * (1.0 - smoothstep(0.08, 0.22, lum)));
      vec3 kit = uLightOnly > 0.5 ? uTint * min(1.0, 0.1 + lum * 1.25) : uTint * min(1.0, 0.22 + lum * 2.2);
      diffuseColor.rgb = mix(kit, diffuseColor.rgb, keep);`,
    );
  };
  m.customProgramCacheKey = () => 'clothes';
  return m;
}

// clip copies that stay on the spot (no root drift) and fit this body's hip height
function fitClips(clips, scene, srcHipsY) {
  const hips = scene.getObjectByName('Hips');
  const bones = new Set();
  scene.traverse((o) => { if (o.isBone) bones.add(o.name); });
  return clips.map((clip) => {
    const c = clip.clone();
    c.tracks = c.tracks.filter((t) => bones.has(t.name.split('.')[0]));
    for (const t of c.tracks) {
      if (t.name !== 'Hips.position') continue;
      const v = t.values, k = hips.position.y / srcHipsY;
      for (let i = 0; i < v.length; i += 3) { v[i] = hips.position.x; v[i + 1] *= k; v[i + 2] = hips.position.z; }
    }
    return c;
  });
}

let assets = null;
export const peopleReady = Promise.all(BODIES.map((b) => new GLTFLoader().loadAsync(b.url).then((g) => ({ ...b, gltf: g }))))
  .then((loaded) => {
    const james = loaded.find((b) => b.id === 'james');
    const jamesHipsY = james.gltf.scene.getObjectByName('Hips').position.y;
    assets = loaded.map((b) => {
      const scene = b.gltf.scene;
      scene.updateMatrixWorld(true);
      const top = scene.getObjectByName('HeadTop_End');
      const topY = top ? top.getWorldPosition(new THREE.Vector3()).y : 180;
      const own = fitClips(b.gltf.animations, scene, scene.getObjectByName('Hips').position.y);
      const borrowed = b === james ? [] : fitClips(james.gltf.animations, scene, jamesHipsY);
      const find = (names) => {
        for (const n of names) { const c = own.find((x) => x.name === n) || borrowed.find((x) => x.name === n); if (c) return c; }
        return own[0];
      };
      const clips = Object.fromEntries(Object.entries(CLIPS).map(([pose, names]) => [pose, find(names)]));
      return { ...b, scene, topY, clips };
    });
    return assets;
  })
  .catch((e) => { console.warn('customer models failed to load, keeping block people', e); return null; });

// bend a bone so it points (bone -> child) along a world direction
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _q = new THREE.Quaternion(), _qb = new THREE.Quaternion(), _qp = new THREE.Quaternion();
function aimBone(bone, child, dir) {
  bone.getWorldPosition(_a); child.getWorldPosition(_b);
  _q.setFromUnitVectors(_b.sub(_a).normalize(), dir);
  bone.getWorldQuaternion(_qb);
  bone.parent.getWorldQuaternion(_qp).invert();
  bone.quaternion.copy(_qp.multiply(_q.multiply(_qb)));
  bone.updateMatrixWorld(true);
}

export function peopleLoaded() { return !!assets; }

// One customer figure: { body, pose(mode, t) }. Returns null until the models have loaded.
export function buildPerson(look) {
  if (!assets) return null;
  let s = (look >>> 0) || 1;
  const r = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
  const a = assets[Math.floor(r() * assets.length)];
  const tint = CLOTHES[Math.floor(r() * CLOTHES.length)];
  const height = 1.62 + r() * 0.24;

  const body = cloneSkinned(a.scene);
  body.scale.setScalar(height / a.topY);
  const mats = new Map();
  body.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = true; o.receiveShadow = true;
    o.frustumCulled = false;
    const swap = (m) => {
      if (/hair|eyelash/i.test(m.name)) return m;
      if (!mats.has(m)) mats.set(m, clothesMaterial(m, tint, a.lightOnly));
      return mats.get(m);
    };
    o.material = Array.isArray(o.material) ? o.material.map(swap) : swap(o.material);
  });

  const mixer = new THREE.AnimationMixer(body);
  const actions = Object.fromEntries(Object.entries(a.clips).map(([pose, clip]) => [pose, mixer.clipAction(clip)]));
  const arm = body.getObjectByName('RightArm'), fore = body.getObjectByName('RightForeArm'), hand = body.getObjectByName('RightHand');
  const hips = body.getObjectByName('Hips');
  const phase = r() * 10;
  let current = null;
  const up = new THREE.Vector3(), rootQ = new THREE.Quaternion();

  return {
    body,
    pose(mode, t) {
      const pose = actions[mode] ? mode : 'idle';
      const act = actions[pose];
      if (pose !== current) {
        if (current) actions[current].stop();
        act.reset().play();
        current = pose;
      }
      const dur = act.getClip().duration;
      // standing poses hold a frame, the cheer plays once and holds its end, the rest loop
      if (HOLD[pose] !== undefined) act.time = dur * HOLD[pose];
      else act.time = pose === 'cheer' ? Math.min(t, dur - 0.01) : (((t + phase) % dur) + dur) % dur;
      mixer.update(0);
      if (pose === 'wave' && arm && fore && hand) {
        // hail the cab: upper arm raised up and out, forearm waving side to side
        body.updateMatrixWorld(true);
        body.getWorldQuaternion(rootQ);
        const side = Math.sign(body.worldToLocal(arm.getWorldPosition(new THREE.Vector3())).x - body.worldToLocal(hips.getWorldPosition(new THREE.Vector3())).x) || -1;
        aimBone(arm, fore, up.set(side * 0.45, 0.88, 0.18).normalize().applyQuaternion(rootQ));
        aimBone(fore, hand, up.set(side * (0.08 + 0.38 * Math.sin(t * 8)), 0.95, 0.2).normalize().applyQuaternion(rootQ));
      }
    },
  };
}
