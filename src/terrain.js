import * as THREE from 'three';
import { createNoise2D } from './noise.js';
import { CONFIG } from './config.js';
import { buildVerifiedRockBlendMaterial, installDetailNormal } from './terrainRockBlend.js';

const noise2D = createNoise2D(20260801);
const { terrain: T, colors: C } = CONFIG;

function fbm(x, z) {
  let amp = 1;
  let freq = 1;
  let sum = 0;
  let norm = 0;
  for (let o = 0; o < T.octaves; o++) {
    sum += noise2D(x * freq, z * freq) * amp;
    norm += amp;
    amp *= T.gain;
    freq *= T.lacunarity;
  }
  return sum / norm; // roughly -1..1
}

// Ridged multifractal (Musgrave-style): folds each octave into a ridge (1 - |noise|),
// squares it to sharpen the crest, then weights it by the previous octave's ridge value
// so detail concentrates into already-ridged areas instead of spreading evenly. This is
// what turns rounded fbm hills into ridgelines and carved valleys.
//
// Blends the full-detail ridge field toward a version built from fewer octaves (a
// broader, lower-frequency shape) so summits round off instead of staying knife-edged.
// The broader shape used to come from a second, independent ridgedFbm(x, z, ridgeOctaves
// - 2) call — but that just redoes the first (ridgeOctaves - 2) iterations of the loop
// below from scratch. Capturing the running sum/norm partway through the same loop gives
// the identical broad value (verified bit-for-bit against the old two-call version) for
// the cost of one extra branch instead of a whole second pass.
const RIDGE_BROAD_OCTAVES = Math.max(1, T.ridgeOctaves - 2);
function ridgeShape(x, z) {
  let amp = 0.5;
  let freq = 1;
  let sum = 0;
  let norm = 0;
  let weight = 1;
  let broadSum = 0;
  let broadNorm = 0;
  for (let o = 0; o < T.ridgeOctaves; o++) {
    let n = 1 - Math.abs(noise2D(x * freq, z * freq));
    n *= n;
    n *= weight;
    weight = THREE.MathUtils.clamp(n * T.ridgeSharpness, 0, 1);
    sum += n * amp;
    norm += amp;
    if (o === RIDGE_BROAD_OCTAVES - 1) {
      broadSum = sum;
      broadNorm = norm;
    }
    freq *= T.lacunarity;
    amp *= T.ridgeGain;
  }
  const detail = sum / norm; // 0..1
  const broad = broadSum / broadNorm; // 0..1
  return THREE.MathUtils.lerp(detail, broad, T.heightSmoothing);
}

// Large-scale landmass shape samples at this fraction of noiseScale (lower frequency),
// so ridges read as peaks on top of rolling continents rather than being uniformly spiky.
const BASE_FREQ_SCALE = 0.35;
// Frequency (relative to the already-scaled sample coords) of the low-frequency lookup
// used to bend ridge sample coordinates — domain warping.
const WARP_FREQUENCY = 0.5;
// Base-elevation range over which ridge detail fades in: below this, terrain stays open,
// flat/rolling ground (room for water and valleys); above it, ridged peaks fully apply.
const RIDGE_MASK_LOW = 0.0;
const RIDGE_MASK_HIGH = 0.45;
const EROSION_EPS = 0.01;

// Unclamped elevation straight from the noise fields, plus the same point's broad
// (ridge-free) landmass height. Kept separate from terrainHeight() so the needle-slope
// check below can sample it at nearby points without recursing into the clamps.
function rawHeight(x, z) {
  const nx = x * T.noiseScale;
  const nz = z * T.noiseScale;

  // Domain warp: offset the ridge sample coordinates with a second, lower-frequency
  // noise lookup so ridgelines bend and flow instead of looking grid-aligned.
  const warpX = noise2D(nx * WARP_FREQUENCY, nz * WARP_FREQUENCY) * T.warpStrength;
  const warpZ = noise2D(nx * WARP_FREQUENCY + 91.7, nz * WARP_FREQUENCY + 91.7) * T.warpStrength;
  const wx = nx + warpX;
  const wz = nz + warpZ;

  const base = fbm(nx * BASE_FREQ_SCALE, nz * BASE_FREQ_SCALE); // -1..1, big rolling landmasses
  const ridged = ridgeShape(wx, wz); // 0..1, rounded ridgelines/valleys

  // Cheap erosion approximation: sharpen the ridge where its own local slope is already
  // steep, leave flat areas smooth. Only samples ridgeShape (not terrainHeight itself), so
  // this stays O(1) and never recurses.
  const ridgedDx = ridgeShape(wx + EROSION_EPS, wz) - ridged;
  const ridgedDz = ridgeShape(wx, wz + EROSION_EPS) - ridged;
  const localSlope = Math.min(Math.hypot(ridgedDx, ridgedDz) / EROSION_EPS, 1);
  const eroded = ridged * (1 + localSlope * T.erosionAmount);

  // Ridges read more strongly on higher ground; low base stays open, flat/rolling terrain.
  const ridgeMask = THREE.MathUtils.smoothstep(base, RIDGE_MASK_LOW, RIDGE_MASK_HIGH);
  // Base layer is weighted up (broad landmass mass under the ridges) while the ridge
  // contribution is weighted down (wide shoulders instead of thin spikes rising off flat ground).
  const combined = base * T.baseWeight + eroded * ridgeMask * T.ridgeAmount;

  const shape = (v) => Math.sign(v) * Math.pow(Math.abs(v), T.shapePower) * T.heightScale + T.baseHeight;
  return { h: shape(combined), broad: shape(base * T.baseWeight) };
}

// World-unit sampling offset for the needle-slope check below — coarse enough to sense a
// spike's own footprint (not single-vertex noise jitter), independent of the mesh's own
// normal-calculation epsilon used by the mesh's own rock/grass slope estimate.
const NEEDLE_SLOPE_EPS = 3;

// Single source of truth for elevation, used by both the mesh and gameplay collision/placement.
export function terrainHeight(x, z) {
  const { h: rawH, broad } = rawHeight(x, z);
  let h = rawH;

  // Needle clamp: where the local height slope exceeds maxLocalSlope, ease this point's height
  // toward the broad, ridge-free landmass shape at the same spot. A lone spike's neighbors
  // are low, so it gets pulled way down; a wide steep face's neighbors are just as steep,
  // so the whole face eases toward the same broad value together and keeps its form.
  if (Number.isFinite(T.maxLocalSlope)) {
    const hx = rawHeight(x + NEEDLE_SLOPE_EPS, z).h;
    const hz = rawHeight(x, z + NEEDLE_SLOPE_EPS).h;
    const slope = (Math.abs(rawH - hx) + Math.abs(rawH - hz)) / (NEEDLE_SLOPE_EPS * 2);
    const ease = THREE.MathUtils.smoothstep(slope, T.maxLocalSlope, T.maxLocalSlope * 1.6);
    h = THREE.MathUtils.lerp(h, broad, ease);
  }

  // Peak ceiling: above peakCeiling, compress the overflow with an exponential rolloff so
  // height asymptotically approaches peakCeiling + peakRolloff and can never spike past it.
  // Summits below the ceiling — the mountains that already look right — are untouched.
  if (h > T.peakCeiling) {
    const over = h - T.peakCeiling;
    h = T.peakCeiling + T.peakRolloff * (1 - Math.exp(-over / Math.max(T.peakRolloff, 1e-3)));
  }

  return h;
}

const SHORE = new THREE.Color(C.terrainShore);
const GRASS = new THREE.Color(C.terrainGrass);
const ROCK = new THREE.Color(C.terrainRock);
const SNOW = new THREE.Color(C.terrainSnow);
const WHITE = new THREE.Color(0xffffff);

const tmpA = new THREE.Color();
const tmpB = new THREE.Color();

function elevationColor(height, slope, out) {
  // Elevation bands: shore -> grass -> rock -> snow.
  if (height < T.elevationShoreHigh) {
    tmpA.copy(SHORE);
    tmpB.copy(GRASS);
    tmpA.lerp(tmpB, THREE.MathUtils.smoothstep(height, T.elevationShoreLow, T.elevationShoreHigh));
  } else if (height < T.elevationRockHigh) {
    tmpA.copy(GRASS);
    tmpB.copy(ROCK);
    tmpA.lerp(tmpB, THREE.MathUtils.smoothstep(height, T.elevationShoreHigh, T.elevationRockHigh));
  } else {
    tmpA.copy(ROCK);
    tmpB.copy(SNOW);
    tmpA.lerp(tmpB, THREE.MathUtils.smoothstep(height, T.elevationRockHigh, T.elevationSnowHigh));
  }
  // Steep slopes read as bare rock regardless of elevation band.
  const rockMix = THREE.MathUtils.clamp(slope * 2.4, 0, 1);
  tmpA.lerp(ROCK, rockMix);
  // Vertex colors are multiplied onto the PBR texture in the shader, so keep them close
  // to white and let the elevation band show through as a subtle tint rather than a flat
  // wash that would hide the texture detail.
  out.copy(WHITE).lerp(tmpA, T.tintStrength);
}

// World units of elevation, per unit of blendSoftness, that the rock/grass height mask's
// transition band spans. Keeps a single 0..1-ish blendSoftness knob meaningful for both
// the (unitless) slope mask and the (world-unit) height mask.
const HEIGHT_SOFTNESS_SCALE = 60;

// Fraction (0=grass, 1=rock) used to blend the two terrain texture sets. A union of the
// slope and height masks — not an average — so steep cliffs read as rock at ANY elevation
// (no flat "snow-line" ring around mountains) while flat, low ground stays grassy.
function rockAmount(height, slope) {
  const slopeMask = THREE.MathUtils.smoothstep(
    slope,
    T.rockSlopeThreshold - T.blendSoftness,
    T.rockSlopeThreshold + T.blendSoftness
  );
  const heightSoft = T.blendSoftness * HEIGHT_SOFTNESS_SCALE;
  const heightMask = THREE.MathUtils.smoothstep(
    height,
    T.rockHeightThreshold - heightSoft,
    T.rockHeightThreshold + heightSoft
  );
  return Math.max(slopeMask, heightMask);
}

const HALF_SIZE = T.size / 2;

// Vertex spacing of the patch's grid. The recenter step below is snapped to a whole
// multiple of this so every rebuild samples the exact same world-space lattice, just
// windowed at a different offset. If the step weren't grid-aligned, each rebuild would
// sample terrainHeight() at a slightly different phase, and the mesh's interpolated
// silhouette (e.g. a distant peak) would visibly shift as the anchor moves.
const SPACING = T.size / T.segments;
const STEP = Math.max(1, Math.round(T.step / SPACING)) * SPACING;

export class TerrainPatch {
  constructor(scene, renderer) {
    this.renderer = renderer;

    const geometry = new THREE.PlaneGeometry(T.size, T.size, T.segments, T.segments);
    geometry.rotateX(-Math.PI / 2);

    const count = geometry.attributes.position.count;
    // itemSize 4: rgb = elevation tint, a = rock/grass blend mask (read as vColor.a by the
    // rock-blend shader; see applyTextures()/terrainRockBlend.js).
    geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(count * 4), 4));
    if (!geometry.attributes.uv) {
      geometry.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
    }

    this.geometry = geometry;
    this.material = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 1,
      metalness: 0,
      fog: true,
    });
    this.mesh = new THREE.Mesh(geometry, this.material);
    scene.add(this.mesh);

    this.anchorX = Infinity;
    this.anchorZ = Infinity;
    this.color = new THREE.Color();

    // Amortized-rebuild scratch state. The staging buffers are allocated once and reused
    // for every future rebuild (no per-rebuild GC pressure) and are only ever copied into
    // the live geometry attributes atomically, once a rebuild has fully finished — so the
    // displayed terrain is always either the old anchor or the new one, never a mix of
    // both (which would show as a seam/pop). this._job is null when idle.
    //
    // Split into two phases per rebuild: 'heights' (one terrainHeight() call per vertex —
    // the expensive noise-field work, amortized across frames like before) then 'colors'
    // (elevation tint + rock/grass blend, derived from the height buffer's own grid
    // neighbours instead of extra terrainHeight() probes — pure arithmetic, no noise calls,
    // so it's cheap enough to run for the whole grid in a single frame; see
    // _computeVertexColor). _stageHeight is a persistent scratch buffer, not part of the
    // geometry itself — heights never get uploaded to the GPU, only the colors/positions
    // derived from them.
    this._stagePos = new Float32Array(count * 3);
    this._stageCol = new Float32Array(count * 4);
    this._stageUV = new Float32Array(count * 2);
    this._stageHeight = new Float32Array(count);
    this._job = null;
  }

  update(playerX, playerZ) {
    const anchorX = Math.round(playerX / STEP) * STEP;
    const anchorZ = Math.round(playerZ / STEP) * STEP;

    // First build ever: do it synchronously so terrain is present for the very first
    // frame (this is a one-time startup cost, not the recurring in-flight hitch).
    if (this.anchorX === Infinity) {
      this._rebuildSync(anchorX, anchorZ);
      this.anchorX = anchorX;
      this.anchorZ = anchorZ;
      return;
    }

    // Every subsequent recenter is amortized across frames. If the player has moved on
    // to a newer anchor before the current job finished, retarget it — we only ever
    // chase the freshest anchor, never waste time finishing a stale intermediate one.
    const targetX = this._job ? this._job.anchorX : this.anchorX;
    const targetZ = this._job ? this._job.anchorZ : this.anchorZ;
    if (anchorX !== targetX || anchorZ !== targetZ) {
      this._job = { anchorX, anchorZ, row: 0, phase: 'heights' };
    }
    if (this._job) this._processJob();
  }

  // Fills outPos/outUV and outHeightBuf[i] for vertex i, whose fixed local-space
  // coordinates are (lx, lz). This is the only step that calls terrainHeight() — the
  // noise-field evaluation — so it's the part that's amortized across frames. Doesn't
  // depend on slope, so it can run fully independently of _computeVertexColor below.
  _computeVertexHeight(anchorX, anchorZ, i, outPos, outUV, outHeightBuf) {
    const pos = this.geometry.attributes.position;
    const lx = pos.getX(i);
    const lz = pos.getZ(i);
    const wx = anchorX + lx;
    const wz = anchorZ + lz;
    const h = terrainHeight(wx, wz);
    outHeightBuf[i] = h;

    // Rim skirt: MESH-render only (terrainHeight()/collision above is untouched — aircraft
    // and rings still test the real heightfield). Eases the rendered vertex toward sea
    // level near the patch border, at a distance already deep in fully-opaque fog, so any
    // sliver that peeks past the fog is a soft down-slope instead of a hard cliff edge.
    const rimT = Math.max(Math.abs(lx), Math.abs(lz)) / HALF_SIZE;
    const renderH = rimT > T.skirtStart ? THREE.MathUtils.lerp(h, 0, THREE.MathUtils.smoothstep(rimT, T.skirtStart, 1)) : h;

    outPos[i * 3] = lx;
    outPos[i * 3 + 1] = renderH;
    outPos[i * 3 + 2] = lz;
    // World-locked planar UVs: derived from world position (not local mesh coords) so
    // the texture stays fixed in world space and doesn't pop/slide when the patch
    // recenters and rebuilds under the player.
    outUV[i * 2] = wx * T.textureScale;
    outUV[i * 2 + 1] = wz * T.textureScale;
  }

  // Fills outCol for vertex i from the already-computed height buffer. Slope is measured
  // against the grid's own neighbouring vertices (one cell away, ~SPACING units) instead
  // of extra terrainHeight() probes at a small fixed offset — free, since those heights
  // are already sitting in the buffer, at the cost of a coarser (and very slightly
  // softer-edged) slope estimate. rockSlopeThreshold in config.js is tuned for this
  // coarser measure. Requires the full height buffer for this rebuild's grid to already
  // be populated (both phase's row loops share the same row-major layout as the geometry,
  // so index math lines up), which is why this only runs once the 'heights' phase is done.
  _computeVertexColor(i, heights, outCol) {
    const rowLength = T.segments + 1;
    const r = (i / rowLength) | 0;
    const c = i - r * rowLength;
    // Clamp to self at the far edge (zero slope there) rather than stepping backward —
    // simpler, and that edge is already deep in fog/skirted toward sea level so the
    // difference is invisible.
    const nx = Math.min(c + 1, T.segments);
    const nz = Math.min(r + 1, T.segments);
    const h = heights[i];
    const hx = heights[r * rowLength + nx];
    const hz = heights[nz * rowLength + c];
    const slope = (Math.abs(h - hx) + Math.abs(h - hz)) / (2 * SPACING);

    elevationColor(h, slope, this.color);
    const rock = rockAmount(h, slope);

    outCol[i * 4] = this.color.r;
    outCol[i * 4 + 1] = this.color.g;
    outCol[i * 4 + 2] = this.color.b;
    outCol[i * 4 + 3] = rock;
  }

  _rebuildSync(anchorX, anchorZ) {
    const pos = this.geometry.attributes.position;
    const col = this.geometry.attributes.color;
    const uv = this.geometry.attributes.uv;

    for (let i = 0; i < pos.count; i++) {
      this._computeVertexHeight(anchorX, anchorZ, i, pos.array, uv.array, this._stageHeight);
    }
    for (let i = 0; i < pos.count; i++) {
      this._computeVertexColor(i, this._stageHeight, col.array);
    }

    pos.needsUpdate = true;
    col.needsUpdate = true;
    uv.needsUpdate = true;
    this.geometry.computeVertexNormals();
    this.mesh.position.set(anchorX, 0, anchorZ);
  }

  // Computes CONFIG.terrain.rebuildRowsPerFrame rows of the pending job's target anchor
  // into the persistent staging buffers, phase by phase. Only once the 'colors' phase
  // (which needs the full height buffer) has run does it copy the staging buffers into
  // the live geometry in one shot and move the mesh — the only point at which the visible
  // terrain changes at all.
  _processJob() {
    const job = this._job;
    const rowLength = T.segments + 1;
    const rowCount = rowLength;

    if (job.phase === 'heights') {
      const endRow = Math.min(job.row + T.rebuildRowsPerFrame, rowCount);
      for (let r = job.row; r < endRow; r++) {
        const base = r * rowLength;
        for (let c = 0; c < rowLength; c++) {
          this._computeVertexHeight(job.anchorX, job.anchorZ, base + c, this._stagePos, this._stageUV, this._stageHeight);
        }
      }
      job.row = endRow;
      if (endRow >= rowCount) {
        job.phase = 'colors';
      }
      return;
    }

    // 'colors' phase: no noise calls, just arithmetic on the already-computed height
    // buffer (~1ms for the whole grid, measured) — cheap enough to finish in one frame
    // instead of chunking further, then finalize immediately.
    const total = rowCount * rowLength;
    for (let i = 0; i < total; i++) {
      this._computeVertexColor(i, this._stageHeight, this._stageCol);
    }

    const pos = this.geometry.attributes.position;
    const col = this.geometry.attributes.color;
    const uv = this.geometry.attributes.uv;
    pos.array.set(this._stagePos);
    col.array.set(this._stageCol);
    uv.array.set(this._stageUV);
    pos.needsUpdate = true;
    col.needsUpdate = true;
    uv.needsUpdate = true;
    this.geometry.computeVertexNormals();
    this.mesh.position.set(job.anchorX, 0, job.anchorZ);

    this.anchorX = job.anchorX;
    this.anchorZ = job.anchorZ;
    this._job = null;
  }

  /**
   * Applies loaded PBR maps to the existing standard material (grass, single-texture —
   * this is the guaranteed-visible baseline) and then, if a renderer was supplied, attempts
   * to upgrade to a grass/rock blended material. Never touches transparency/visibility —
   * a failed or partial call must not be able to hide terrain.
   */
  applyTextures({ grass, rock }) {
    this.material.map = grass.map;
    this.material.normalMap = grass.normalMap;
    this.material.normalScale = new THREE.Vector2(T.normalScale, T.normalScale);
    // Packed AO/Roughness/Metalness: three.js reads roughness from G and metalness from B.
    this.material.roughnessMap = grass.armMap;
    this.material.metalnessMap = grass.armMap;
    this.material.metalness = 0.05;
    this.material.needsUpdate = true;
    this.textures = { grass, rock };

    installDetailNormal(this.material, grass.normalMap, T.detailNormalScale / T.textureScale, T.detailNormalStrength);

    if (!rock || !this.renderer) return;

    const blended = buildVerifiedRockBlendMaterial({
      renderer: this.renderer,
      baseMaterial: this.material,
      grass,
      rock,
      rockUvScale: T.cliffTextureScale / T.textureScale,
      uniforms: {
        rockNormalScale: T.cliffNormalScale,
        detailUvRatio: T.detailNormalScale / T.textureScale,
        detailStrength: T.detailNormalStrength,
      },
    });
    if (!blended) return; // buildVerifiedRockBlendMaterial already logged why; grass-only stays live.

    const previous = this.material;
    this.material = blended;
    this.mesh.material = blended;
    previous.dispose();
  }

  dispose() {
    this.geometry.dispose();
    this.material.dispose();
  }
}
