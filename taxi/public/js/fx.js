import * as THREE from 'three';

function softTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.45, 'rgba(255,255,255,0.5)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad; g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
export const glowTexture = softTexture();

// Pooled sprite particles: additive (sparks, flames, coins) and normal (smoke, dust, spray).
export class FX {
  constructor(scene) {
    this.scene = scene;
    this.add = this.makePool(260, true);
    this.norm = this.makePool(160, false);
    this.shown = new THREE.Vector3();
  }

  makePool(n, additive) {
    const arr = [];
    for (let i = 0; i < n; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({
        map: glowTexture, transparent: true, depthWrite: false, fog: true,
        blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      }));
      s.visible = false;
      this.scene.add(s);
      arr.push({ s, v: new THREE.Vector3(), life: 0, max: 1, size: 1, grow: 0, grav: 0, a0: 1 });
    }
    return arr;
  }

  spawn(pool, p, v, color, size, life, grav = 0, grow = 0, alpha = 1) {
    const q = pool.find((x) => x.life <= 0);
    if (!q) return;
    q.life = q.max = life;
    q.size = size; q.grow = grow; q.grav = grav; q.a0 = alpha;
    q.s.position.copy(p);
    q.v.copy(v);
    q.s.material.color.set(color);
    q.s.visible = true;
  }

  spark(p, v, color, size = 0.2, life = 0.5, grav = 9) { this.spawn(this.add, p, v, color, size, life, grav, -size * 0.8); }
  smoke(p, v, color, size = 0.8, life = 0.9, alpha = 0.5) { this.spawn(this.norm, p, v, color, size, life, -0.3, size * 1.6, alpha); }

  burst(p, color, n, speed, size = 0.2, life = 0.6, grav = 9) {
    const v = new THREE.Vector3();
    for (let i = 0; i < n; i++) {
      v.set(Math.random() - 0.5, Math.random() * 0.9 + 0.2, Math.random() - 0.5).normalize().multiplyScalar(speed * (0.4 + Math.random() * 0.6));
      this.spark(p, v, color, size * (0.6 + Math.random() * 0.8), life * (0.6 + Math.random() * 0.7), grav);
    }
  }

  coins(p, n = 30) {
    const v = new THREE.Vector3();
    for (let i = 0; i < n; i++) {
      v.set((Math.random() - 0.5) * 8, 7 + Math.random() * 8, (Math.random() - 0.5) * 8);
      this.spark(p, v, i % 3 === 0 ? 0xffffff : 0xffcf33, 0.35 + Math.random() * 0.3, 1.1 + Math.random() * 0.6, 14);
    }
  }

  splash(p) {
    const v = new THREE.Vector3();
    for (let i = 0; i < 50; i++) {
      v.set((Math.random() - 0.5) * 9, 6 + Math.random() * 9, (Math.random() - 0.5) * 9);
      this.spawn(this.add, p, v, 0xbfe8ff, 0.5, 1.2, 16, -0.2);
    }
    for (let i = 0; i < 12; i++) {
      v.set((Math.random() - 0.5) * 5, 1 + Math.random() * 2, (Math.random() - 0.5) * 5);
      this.smoke(p, v, 0xe8f6ff, 1.4, 1.2, 0.6);
    }
  }

  update(dt) {
    for (const pool of [this.add, this.norm]) {
      for (const q of pool) {
        if (q.life <= 0) continue;
        q.life -= dt;
        if (q.life <= 0) { q.s.visible = false; continue; }
        q.v.y -= q.grav * dt;
        q.s.position.addScaledVector(q.v, dt);
        const k = q.life / q.max;
        q.size = Math.max(0.01, q.size + q.grow * dt);
        q.s.scale.setScalar(q.size);
        q.s.material.opacity = k * q.a0;
      }
    }
  }
}
