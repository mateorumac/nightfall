import * as THREE from 'three';
import { CONFIG } from './config.js';

const { colors: C, stars: S, sun: SUN, sky: SKY } = CONFIG;

// Shared sun direction: low on the horizon, used by lighting, sky glow and the sun sprite.
export const SUN_DIRECTION = new THREE.Vector3(0.55, 0.16, -0.82).normalize();

const DOME_RADIUS = 2600;

// Injected into MeshBasicMaterial's `#include <color_fragment>` (see installSkyGlow
// below) to compute the top->horizon gradient plus the warm sunset atmosphere PER PIXEL,
// instead of the old per-vertex approach: that blended a pow(sunAlign, 26) glow into
// vertex colors on a 32x24 dome, which only ever sampled the falloff at a couple of
// vertices near the sun and linearly interpolated the rest — an imprecise, blocky, muddy
// smear rather than a clean atmosphere. Doing this in the fragment shader instead makes
// it exact and smooth at any dome resolution.
const SKY_GLOW_CHUNK = `
  vec3 n = normalize( vSkyDir );

  float heightT = clamp( n.y * 0.5 + 0.5, 0.0, 1.0 );
  vec3 skyColor = mix( uHorizon, uSkyTop, smoothstep( 0.15, 0.75, heightT ) );

  // Directional horizon warmth: strongest near the horizon (n.y close to 0) and on the
  // sun's side of the compass (azimuthal alignment with uSunDirection), fading around
  // to the cool base gradient on the far side — makes the horizon feel directional.
  vec2 nAz = normalize( n.xz + vec2( 1e-5 ) );
  vec2 sunAz = normalize( uSunDirection.xz + vec2( 1e-5 ) );
  float azAlign = dot( nAz, sunAz );
  float horizonBand = 1.0 - smoothstep( 0.0, 0.55, abs( n.y ) );
  float warmSide = smoothstep( -0.3, 1.0, azAlign );
  skyColor = mix( skyColor, uHorizonWarm, horizonBand * warmSide * uHorizonWarmStrength );

  // Sun-centered atmospheric glow: broad, soft, saturated warm gradient that fades with
  // full angular distance from the sun (so it also fades toward the zenith when the sun
  // sits low), layered on top of the directional horizon warmth.
  float sunAlign = max( dot( n, normalize( uSunDirection ) ), 0.0 );
  float glow = pow( sunAlign, uGlowSpread ) * uGlowIntensity;
  skyColor = mix( skyColor, uGlowColor, clamp( glow, 0.0, 1.0 ) );

  diffuseColor.rgb *= skyColor;
`;

function installSkyGlow(shader) {
  Object.assign(shader.uniforms, {
    uSkyTop: { value: new THREE.Color(C.skyTop) },
    uHorizon: { value: new THREE.Color(C.fogHorizon) },
    uHorizonWarm: { value: new THREE.Color(SKY.horizonWarmColor) },
    uHorizonWarmStrength: { value: SKY.horizonWarmStrength },
    uGlowColor: { value: new THREE.Color(SKY.glowColor) },
    uGlowIntensity: { value: SKY.glowIntensity },
    uGlowSpread: { value: SKY.glowSpread },
    uSunDirection: { value: SUN_DIRECTION },
  });

  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\nvarying vec3 vSkyDir;')
    .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSkyDir = position;');

  shader.fragmentShader = shader.fragmentShader
    .replace(
      '#include <common>',
      '#include <common>\nvarying vec3 vSkyDir;\nuniform vec3 uSkyTop;\nuniform vec3 uHorizon;\nuniform vec3 uHorizonWarm;\nuniform float uHorizonWarmStrength;\nuniform vec3 uGlowColor;\nuniform float uGlowIntensity;\nuniform float uGlowSpread;\nuniform vec3 uSunDirection;'
    )
    .replace('#include <color_fragment>', SKY_GLOW_CHUNK);
}

// Sphere-only sky dome: local vertex position doubles as the per-pixel view direction
// (see vSkyDir above), since the dome is centered on the camera every frame and never
// rotated or scaled. All color comes from installSkyGlow's fragment shader now — no
// vertex color attribute needed.
function buildSkyDome() {
  const geometry = new THREE.SphereGeometry(DOME_RADIUS, 48, 32);

  const material = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    side: THREE.BackSide,
    fog: false,
    depthWrite: false,
    toneMapped: false,
  });
  material.onBeforeCompile = installSkyGlow;

  return { geometry, material, mesh: new THREE.Mesh(geometry, material) };
}

/**
 * A small bright core plus a tight saturated warm halo — not a wide soft blob. The
 * halo stays the same warm hue all the way out to fully transparent (never fades
 * toward grey), so bloom picks up a clean disc instead of smearing a desaturated haze.
 */
function buildSunTexture() {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  const core = new THREE.Color(SUN.coreColor);
  const glow = new THREE.Color(SUN.glowColor);
  const coreCss = `rgb(${core.r * 255}, ${core.g * 255}, ${core.b * 255})`;
  const glowCss = (a) => `rgba(${glow.r * 255}, ${glow.g * 255}, ${glow.b * 255}, ${a})`;

  const midStop = SUN.coreSize + (1 - SUN.coreSize) * SUN.glowFalloff;

  const grad = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grad.addColorStop(0, coreCss);
  grad.addColorStop(SUN.coreSize, coreCss);
  grad.addColorStop(Math.min(SUN.coreSize + 0.04, midStop), glowCss(0.85));
  grad.addColorStop(midStop, glowCss(0.35));
  grad.addColorStop(1, glowCss(0));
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
    this.sun.scale.setScalar(SUN.spriteScale);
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
