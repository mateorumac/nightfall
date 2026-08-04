import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { CONFIG } from './config.js';
import { terrainHeight } from './terrain.js';

const F = CONFIG.flight;
const JET_URL = `${import.meta.env.BASE_URL}jet.glb`;

// The rendered terrain mesh only has vertices every (terrain.size / terrain.segments)
// world units and linearly interpolates between them (see TerrainPatch._computeVertex in
// terrain.js) -- but terrainHeight() itself is a much higher-frequency analytic function.
// Measured up to ~50 world units of divergence between the two inside a single grid cell
// on this terrain config. Sampling terrainHeight() directly for collision meant the
// aircraft could "crash" into a noise spike the rendered surface never actually showed,
// which is exactly the "clipped a mountain that wasn't there" bug. groundHeightAsSeen()
// below reproduces the mesh's own bilinear interpolation of its 4 surrounding lattice
// vertices, so collision only ever fires on terrain the player could actually see.
const TERRAIN_LATTICE_SPACING = CONFIG.terrain.size / CONFIG.terrain.segments;

function groundHeightAsSeen(x, z) {
  const gx = x / TERRAIN_LATTICE_SPACING;
  const gz = z / TERRAIN_LATTICE_SPACING;
  const x0 = Math.floor(gx);
  const z0 = Math.floor(gz);
  const tx = gx - x0;
  const tz = gz - z0;
  const x0w = x0 * TERRAIN_LATTICE_SPACING;
  const x1w = x0w + TERRAIN_LATTICE_SPACING;
  const z0w = z0 * TERRAIN_LATTICE_SPACING;
  const z1w = z0w + TERRAIN_LATTICE_SPACING;
  const h00 = terrainHeight(x0w, z0w);
  const h10 = terrainHeight(x1w, z0w);
  const h01 = terrainHeight(x0w, z1w);
  const h11 = terrainHeight(x1w, z1w);
  const hTop = h00 + (h10 - h00) * tx;
  const hBottom = h01 + (h11 - h01) * tx;
  return hTop + (hBottom - hTop) * tz;
}

function buildShadowTexture() {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const grad = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(4, 5, 8, 0.55)');
  grad.addColorStop(0.7, 'rgba(4, 5, 8, 0.25)');
  grad.addColorStop(1, 'rgba(4, 5, 8, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  return new THREE.CanvasTexture(canvas);
}

// Kept as the visible aircraft until jet.glb resolves (and as a fallback if it fails).
function buildPlaceholderMesh() {
  const disposables = { geometries: [], materials: [] };
  const track = (obj) => {
    if (obj.isMaterial) disposables.materials.push(obj);
    if (obj.isBufferGeometry) disposables.geometries.push(obj);
    return obj;
  };

  const group = new THREE.Group();

  const bodyMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x1c2130,
      metalness: 0.6,
      roughness: 0.35,
      envMapIntensity: CONFIG.aircraft.envMapIntensity,
    })
  );
  const cockpitMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x05060a,
      metalness: 0.4,
      roughness: 0.2,
      envMapIntensity: CONFIG.aircraft.envMapIntensity,
    })
  );
  const accentMat = track(
    new THREE.MeshStandardMaterial({
      color: CONFIG.colors.accent,
      emissive: CONFIG.colors.accent,
      emissiveIntensity: 0.25,
      metalness: 0.3,
      roughness: 0.4,
    })
  );

  // Fuselage: nose points -Z (forward).
  const fuselageGeo = track(new THREE.CylinderGeometry(0.35, 0.55, 3.2, 10));
  const fuselage = new THREE.Mesh(fuselageGeo, bodyMat);
  fuselage.rotation.x = Math.PI / 2;
  fuselage.position.z = 0.2;
  group.add(fuselage);

  const noseGeo = track(new THREE.ConeGeometry(0.35, 1.1, 10));
  const nose = new THREE.Mesh(noseGeo, bodyMat);
  nose.rotation.x = -Math.PI / 2;
  nose.position.z = -1.85;
  group.add(nose);

  const tailCapGeo = track(new THREE.SphereGeometry(0.28, 8, 8));
  const tailCap = new THREE.Mesh(tailCapGeo, bodyMat);
  tailCap.position.z = 1.8;
  group.add(tailCap);

  const cockpitGeo = track(new THREE.SphereGeometry(0.3, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.55));
  const cockpit = new THREE.Mesh(cockpitGeo, cockpitMat);
  cockpit.position.set(0, 0.32, -0.6);
  group.add(cockpit);

  // Swept wings.
  const wingGeo = track(new THREE.BoxGeometry(2.6, 0.06, 0.9));
  const wingL = new THREE.Mesh(wingGeo, bodyMat);
  wingL.position.set(-1.35, -0.05, 0.35);
  wingL.rotation.z = 0.06;
  wingL.rotation.y = 0.35;
  group.add(wingL);

  const wingR = new THREE.Mesh(wingGeo, bodyMat);
  wingR.position.set(1.35, -0.05, 0.35);
  wingR.rotation.z = -0.06;
  wingR.rotation.y = -0.35;
  group.add(wingR);

  // Tail fin.
  const finGeo = track(new THREE.BoxGeometry(0.06, 0.9, 0.7));
  const fin = new THREE.Mesh(finGeo, bodyMat);
  fin.position.set(0, 0.5, 1.5);
  group.add(fin);

  // Horizontal stabilizers.
  const stabGeo = track(new THREE.BoxGeometry(1.2, 0.05, 0.4));
  const stabL = new THREE.Mesh(stabGeo, bodyMat);
  stabL.position.set(-0.6, 0.1, 1.65);
  group.add(stabL);
  const stabR = new THREE.Mesh(stabGeo, bodyMat);
  stabR.position.set(0.6, 0.1, 1.65);
  group.add(stabR);

  // Amber accent stripe.
  const stripeGeo = track(new THREE.BoxGeometry(0.08, 0.03, 2.6));
  const stripe = new THREE.Mesh(stripeGeo, accentMat);
  stripe.position.set(0, 0.15, 0.1);
  group.add(stripe);

  return { group, disposables };
}

// Collects every geometry/material/texture under root exactly once, so shared glTF
// resources (e.g. one material used by several meshes) aren't disposed twice. envMap
// is deliberately excluded: glTF materials pick up scene.environment automatically,
// and that texture is owned/disposed by EnvironmentLighting, not by us.
function collectGLTFDisposables(root) {
  const geometries = new Set();
  const materials = new Set();
  const textures = new Set();
  const textureKeys = ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap', 'aoMap', 'bumpMap', 'alphaMap'];

  root.traverse((obj) => {
    if (!obj.isMesh) return;
    if (obj.geometry) geometries.add(obj.geometry);
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (const mat of mats) {
      if (!mat) continue;
      materials.add(mat);
      for (const key of textureKeys) {
        if (mat[key]) textures.add(mat[key]);
      }
    }
  });

  return { geometries, materials, textures };
}

// Half-extents of a fresh, unparented object's local-space bounding box along the game's
// wingspan (X) and nose-tail (Z) axes, scaled to match whatever visual scale the object
// will actually be shown at. Used to size the collision footprint (see aircraft.js
// Aircraft.update) off the real model instead of a guessed constant, per axis convention:
// nose points +Z, wings extend along X (see CONFIG.aircraft.rotationOffset comment).
function measureFootprint(object3D, scale) {
  const box = new THREE.Box3().setFromObject(object3D);
  const size = box.getSize(new THREE.Vector3());
  return { halfSpan: (size.x * scale) / 2, halfLength: (size.z * scale) / 2 };
}

function disposeCollected({ geometries, materials, textures }) {
  for (const g of geometries) g.dispose();
  for (const m of materials) m.dispose();
  for (const t of textures) t.dispose();
}

export class Aircraft {
  constructor(scene) {
    this.scene = scene;

    // Rig: the flight model drives this transform directly and never swaps out.
    // Only the visual child underneath it changes when jet.glb finishes loading.
    this.mesh = new THREE.Group();
    scene.add(this.mesh);

    const placeholder = buildPlaceholderMesh();
    this._placeholderDisposables = placeholder.disposables;
    this._placeholderActive = true;
    this.visual = placeholder.group;
    // Measured before parenting (matrixWorld is still just its own identity-based local
    // transform) so this is a pure local-space size, not skewed by the rig's current
    // position/rotation. Replaced with the real model's measurement in _swapToModel.
    this.footprint = measureFootprint(placeholder.group, 1);
    this.mesh.add(this.visual);
    this._right = new THREE.Vector3();

    this._modelDisposables = null;
    this._disposed = false;
    this._loadModel();

    this.shadowTexture = buildShadowTexture();
    const shadowGeo = new THREE.CircleGeometry(1, 24);
    shadowGeo.rotateX(-Math.PI / 2);
    const shadowMat = new THREE.MeshBasicMaterial({
      map: this.shadowTexture,
      transparent: true,
      depthWrite: false,
      toneMapped: false,
    });
    this.shadow = new THREE.Mesh(shadowGeo, shadowMat);
    this.shadow.renderOrder = -0.5;
    scene.add(this.shadow);
    this._shadowGeo = shadowGeo;
    this._shadowMat = shadowMat;

    this.reset();
  }

  async _loadModel() {
    const dracoLoader = new DRACOLoader();
    // No setDecoderPath(): keeps DRACOLoader's own bundled decoder URLs (resolved via
    // import.meta.url), which Vite picks up and copies into the build automatically.
    this._dracoLoader = dracoLoader;

    const loader = new GLTFLoader();
    loader.setDRACOLoader(dracoLoader);
    loader.setMeshoptDecoder(MeshoptDecoder);

    try {
      const gltf = await loader.loadAsync(JET_URL);
      if (this._disposed) {
        disposeCollected(collectGLTFDisposables(gltf.scene));
        return;
      }
      this._swapToModel(gltf.scene);
    } catch (err) {
      console.error(
        'Aircraft: failed to load jet.glb. If this is a decompression error ' +
          '(Draco/Meshopt), re-export the GLB uncompressed and try again.',
        err
      );
    }
  }

  _swapToModel(model) {
    const A = CONFIG.aircraft;

    // Recenter: shift the model so its bounding-box center sits at the container's
    // origin, so banking/pitch rotate around the aircraft's center, not an off-pivot.
    const box = new THREE.Box3().setFromObject(model);
    // Real model is very likely a different size than the placeholder's guessed
    // dimensions — replace the collision footprint with the actual measurement, scaled
    // to match the container's scale, now that it's available.
    const modelSize = box.getSize(new THREE.Vector3());
    this.footprint = { halfSpan: (modelSize.x * A.scale) / 2, halfLength: (modelSize.z * A.scale) / 2 };
    const center = box.getCenter(new THREE.Vector3());
    model.position.sub(center);

    model.traverse((obj) => {
      if (!obj.isMesh) return;
      obj.castShadow = true;
      obj.receiveShadow = true;
      // MeshStandardMaterial (glTF's default PBR material) picks up scene.environment
      // automatically when no explicit envMap is set. Dial down its intensity so the
      // shadow side doesn't glow, and clamp roughness/metalness so the strong directional
      // sun doesn't throw bloom-triggering specular glints — see CONFIG.aircraft.
      for (const mat of Array.isArray(obj.material) ? obj.material : [obj.material]) {
        if (!mat) continue;
        if ('envMapIntensity' in mat) mat.envMapIntensity = A.envMapIntensity;
        if ('roughness' in mat) mat.roughness = Math.max(mat.roughness, A.roughnessFloor);
        if ('metalness' in mat) mat.metalness = Math.min(mat.metalness, A.metalnessCap);
        if ('emissiveIntensity' in mat) mat.emissiveIntensity = Math.min(mat.emissiveIntensity, A.emissiveIntensityCap);
        if (mat.color) mat.color.multiplyScalar(A.albedoScale);
      }
    });

    const container = new THREE.Group();
    container.add(model);
    container.scale.setScalar(A.scale);
    container.rotation.set(A.rotationOffset.x, A.rotationOffset.y, A.rotationOffset.z);
    container.position.y = A.yOffset;

    this.mesh.remove(this.visual);
    if (this._placeholderActive) {
      disposeCollected({
        geometries: new Set(this._placeholderDisposables.geometries),
        materials: new Set(this._placeholderDisposables.materials),
        textures: new Set(),
      });
      this._placeholderActive = false;
    }

    this.mesh.add(container);
    this.visual = container;
    this._modelDisposables = collectGLTFDisposables(model);
  }

  reset() {
    this.position = new THREE.Vector3(0, 140, 0);
    this.heading = 0;
    this.pitch = 0;
    this.roll = 0;
    this.speed = F.cruiseSpeed;
    this.forward = new THREE.Vector3(0, 0, -1);
    this.crashed = false;
    this._syncMesh();
  }

  /** Advances flight state. Returns true if the aircraft crashed this frame.
   *  `opts.skipCrash` runs physics with no collision test at all (not even a check that
   *  never surfaces the result) -- used by the intro autopilot cinematic, which used to
   *  run the normal crash test and then just discard a true result, but the crash test
   *  itself snaps the aircraft's y down onto the terrain/water surface as its side
   *  effect, so the plane visibly sank into the ground for a frame before the discarded
   *  flag let it carry on. Skipping the test outright avoids that snap entirely. */
  update(dt, control, opts = {}) {
    if (this.crashed) return true;

    const targetSpeed = control.boost ? F.boostSpeed : F.cruiseSpeed;
    this.speed = THREE.MathUtils.damp(this.speed, targetSpeed, F.boostLerp, dt);

    this.heading -= control.turn * F.yawRate * dt;

    if (Math.abs(control.pitch) > 0.001) {
      this.pitch += control.pitch * F.pitchRate * dt;
    } else {
      this.pitch = THREE.MathUtils.damp(this.pitch, 0, F.autoLevelRate, dt);
    }
    this.pitch = THREE.MathUtils.clamp(this.pitch, -F.pitchClamp, F.pitchClamp);

    const targetRoll = THREE.MathUtils.clamp(-control.turn * F.rollFromYaw, -1, 1);
    this.roll = THREE.MathUtils.damp(this.roll, targetRoll, F.rollLerp, dt);

    const euler = new THREE.Euler(this.pitch, this.heading, this.roll, 'YXZ');
    this.forward.set(0, 0, -1).applyEuler(euler);
    this._right.set(1, 0, 0).applyEuler(euler);

    this.position.addScaledVector(this.forward, this.speed * dt);

    const floor = Math.max(terrainHeight(this.position.x, this.position.z), 0);
    const ceiling = floor + F.maxAltitude;
    if (this.position.y > ceiling) this.position.y = ceiling;

    if (opts.skipCrash) {
      this._syncMesh(euler, floor);
      return false;
    }

    // Crash test: sample points matching the aircraft's real footprint (nose/tail/
    // wingtips, from its bounding box — see measureFootprint/_swapToModel), not just the
    // center, against groundHeightAsSeen() (the rendered surface, not the raw noise —
    // see its comment above). A single wingtip grazing over a cliff edge shouldn't kill
    // the player, so only the fuselage/nose sample (the core of the body) crashes on its
    // own; the extremities (tail/wingtips) get their own, more forgiving margin and only
    // count if C.points of them are breached at once — i.e. the body is genuinely
    // plowing in, not just clipping an edge.
    const C = CONFIG.collision;
    const halfLength = this.footprint.halfLength * C.footprintScale;
    const halfSpan = this.footprint.halfSpan * C.footprintScale;
    const px = this.position.x;
    const py = this.position.y;
    const pz = this.position.z;
    const extremityMargin = C.margin * C.wingtipForgiveness;

    // Each sample point's HEIGHT, not just its horizontal position, has to follow the
    // aircraft's actual pitch/roll — forward.y and _right.y are exactly that tilt (both
    // vectors already went through the full euler above). Using the flat center height
    // for every point would place e.g. a banked-up wingtip's sample well below where it
    // visually is, reading as a hit that was never actually close.
    const centerClear = py - Math.max(groundHeightAsSeen(px, pz), 0);
    const noseClear =
      py +
      this.forward.y * halfLength -
      Math.max(groundHeightAsSeen(px + this.forward.x * halfLength, pz + this.forward.z * halfLength), 0);
    const tailClear =
      py -
      this.forward.y * halfLength -
      Math.max(groundHeightAsSeen(px - this.forward.x * halfLength, pz - this.forward.z * halfLength), 0);
    const wingLClear =
      py -
      this._right.y * halfSpan -
      Math.max(groundHeightAsSeen(px - this._right.x * halfSpan, pz - this._right.z * halfSpan), 0);
    const wingRClear =
      py +
      this._right.y * halfSpan -
      Math.max(groundHeightAsSeen(px + this._right.x * halfSpan, pz + this._right.z * halfSpan), 0);

    const coreHit = centerClear < C.margin || noseClear < C.margin;
    let extremityHits = 0;
    if (tailClear < extremityMargin) extremityHits++;
    if (wingLClear < extremityMargin) extremityHits++;
    if (wingRClear < extremityMargin) extremityHits++;

    if (coreHit || extremityHits >= C.points) {
      if (typeof window !== 'undefined' && window.__debugCollision) {
        console.log('[collision]', {
          aircraftPos: { x: px, y: py, z: pz },
          margin: C.margin,
          footprintScale: C.footprintScale,
          halfSpan,
          halfLength,
          rawFootprint: this.footprint,
          points: {
            center: { clearance: centerClear },
            nose: { clearance: noseClear },
            tail: { clearance: tailClear },
            wingL: { clearance: wingLClear },
            wingR: { clearance: wingRClear },
          },
          coreHit,
          extremityHits,
        });
      }
      this.position.y = Math.max(this.position.y, floor);
      this.crashed = true;
    }

    this._syncMesh(euler, floor);
    return this.crashed;
  }

  _syncMesh(euler, floor) {
    this.mesh.position.copy(this.position);
    if (euler) this.mesh.setRotationFromEuler(euler);

    const groundY = floor !== undefined ? floor : Math.max(terrainHeight(this.position.x, this.position.z), 0);
    const altitude = Math.max(this.position.y - groundY, 0);
    const scale = THREE.MathUtils.clamp(1.4 - altitude * 0.012, 0.25, 1.4);
    this.shadow.position.set(this.position.x, groundY + 0.15, this.position.z);
    this.shadow.scale.setScalar(scale * 2.2);
    this._shadowMat.opacity = THREE.MathUtils.clamp(1 - altitude * 0.006, 0.08, 0.85);
  }

  dispose() {
    this._disposed = true;
    this.mesh.parent?.remove(this.mesh);
    this.shadow.parent?.remove(this.shadow);

    if (this._placeholderActive) {
      disposeCollected({
        geometries: new Set(this._placeholderDisposables.geometries),
        materials: new Set(this._placeholderDisposables.materials),
        textures: new Set(),
      });
    }
    if (this._modelDisposables) disposeCollected(this._modelDisposables);
    this._dracoLoader?.dispose();

    this._shadowGeo.dispose();
    this._shadowMat.dispose();
    this.shadowTexture.dispose();
  }
}
