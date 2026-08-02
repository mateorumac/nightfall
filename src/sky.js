import * as THREE from 'three';
import { CONFIG } from './config.js';

const { colors: C, stars: S } = CONFIG;

// Shared sun direction: low on the horizon, used by lighting, sky glow and the sun sprite.
export const SUN_DIRECTION = new THREE.Vector3(0.55, 0.16, -0.82).normalize();

const DOME_RADIUS = 2600;

function buildSkyDome() {
  const geometry = new THREE.SphereGeometry(DOME_RADIUS, 32, 24);
  const pos = geometry.attributes.position;
  const colors = new Float32Array(pos.count * 3);

  const top = new THREE.Color(C.skyTop);
  const horizon = new THREE.Color(C.fogHorizon);
  const glow = new THREE.Color(C.sunGlow);
  const c = new THREE.Color();
  const n = new THREE.Vector3();

  for (let i = 0; i < pos.count; i++) {
    n.set(pos.getX(i), pos.getY(i), pos.getZ(i)).normalize();
    const t = THREE.MathUtils.clamp(n.y * 0.5 + 0.5, 0, 1);
    c.copy(horizon).lerp(top, THREE.MathUtils.smoothstep(t, 0.15, 0.75));

    const sunAlign = Math.max(0, n.dot(SUN_DIRECTION));
    const glowAmount = Math.pow(sunAlign, 26) * 0.55;
    c.lerp(glow, glowAmount);

    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }

  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));

  const material = new THREE.MeshBasicMaterial({
    vertexColors: true,
    side: THREE.BackSide,
    fog: false,
    depthWrite: false,
    toneMapped: false,
  });

  return { geometry, material, mesh: new THREE.Mesh(geometry, material) };
}

function buildSunTexture() {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const grad = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(255, 240, 220, 1)');
  grad.addColorStop(0.25, 'rgba(255, 207, 158, 0.55)');
  grad.addColorStop(1, 'rgba(255, 178, 122, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function buildStars() {
  const positions = new Float32Array(S.count * 3);
  const radius = DOME_RADIUS * 0.98;
  for (let i = 0; i < S.count; i++) {
    const elevation = THREE.MathUtils.lerp(S.minElevation, 1, Math.random());
    const theta = Math.random() * Math.PI * 2;
    const y = Math.sin((elevation * Math.PI) / 2);
    const r = Math.cos((elevation * Math.PI) / 2);
    positions[i * 3] = Math.cos(theta) * r * radius;
    positions[i * 3 + 1] = y * radius;
    positions[i * 3 + 2] = Math.sin(theta) * r * radius;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const material = new THREE.PointsMaterial({
    color: 0xffffff,
    size: 2.4,
    sizeAttenuation: false,
    transparent: true,
    opacity: 0.75,
    fog: false,
    depthWrite: false,
    toneMapped: false,
  });
  return { geometry, material, points: new THREE.Points(geometry, material) };
}

export class Sky {
  constructor(scene) {
    const dome = buildSkyDome();
    this.domeGeometry = dome.geometry;
    this.domeMaterial = dome.material;
    this.dome = dome.mesh;
    this.dome.renderOrder = -2;
    scene.add(this.dome);

    const stars = buildStars();
    this.starsGeometry = stars.geometry;
    this.starsMaterial = stars.material;
    this.stars = stars.points;
    this.stars.renderOrder = -1;
    scene.add(this.stars);

    this.sunTexture = buildSunTexture();
    this.sunMaterial = new THREE.SpriteMaterial({
      map: this.sunTexture,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
      toneMapped: false,
    });
    this.sun = new THREE.Sprite(this.sunMaterial);
    this.sun.scale.setScalar(420);
    scene.add(this.sun);
  }

  update(cameraPosition) {
    this.dome.position.copy(cameraPosition);
    this.stars.position.copy(cameraPosition);
    this.sun.position.copy(cameraPosition).addScaledVector(SUN_DIRECTION, DOME_RADIUS * 0.85);
  }

  dispose() {
    this.domeGeometry.dispose();
    this.domeMaterial.dispose();
    this.starsGeometry.dispose();
    this.starsMaterial.dispose();
    this.sunTexture.dispose();
    this.sunMaterial.dispose();
  }
}
