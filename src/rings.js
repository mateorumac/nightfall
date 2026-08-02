import * as THREE from 'three';
import { CONFIG } from './config.js';
import { terrainHeight } from './terrain.js';

const R = CONFIG.rings;

function buildRingMesh() {
  const group = new THREE.Group();

  // Bloom (see postfx.js) now provides the glow around the emissive core, so there's
  // no need for a separate fake additive halo mesh.
  const coreGeo = new THREE.TorusGeometry(R.radius, R.tubeRadius, R.radialSegments, R.tubularSegments);
  const coreMat = new THREE.MeshStandardMaterial({
    color: CONFIG.colors.accent,
    emissive: CONFIG.colors.accent,
    emissiveIntensity: 1.4,
    metalness: 0.2,
    roughness: 0.3,
    toneMapped: false,
  });
  const core = new THREE.Mesh(coreGeo, coreMat);
  group.add(core);

  return { group, geometries: [coreGeo], materials: [coreMat] };
}

class Ring {
  constructor(scene, center, axis) {
    const built = buildRingMesh();
    this.group = built.group;
    this._geometries = built.geometries;
    this._materials = built.materials;

    this.center = center.clone();
    this.axis = axis.clone().normalize();

    this.group.position.copy(this.center);
    this.group.lookAt(this.center.clone().add(this.axis));
    scene.add(this.group);

    this.resolved = false;
  }

  dispose(scene) {
    scene.remove(this.group);
    for (const g of this._geometries) g.dispose();
    for (const m of this._materials) m.dispose();
  }
}

export class RingCourse {
  constructor(scene) {
    this.scene = scene;
    this.rings = [];
    this.score = 0;
    this.passed = 0;
    this.cursor = new THREE.Vector3();
    this.courseHeading = 0;
    this.onScore = null;
    this.onMiss = null;
    this.reset(new THREE.Vector3(0, 140, 0), 0);
  }

  reset(startPosition, startHeading) {
    for (const ring of this.rings) ring.dispose(this.scene);
    this.rings.length = 0;

    this.score = 0;
    this.passed = 0;
    this.courseHeading = startHeading;
    this.cursor.copy(startPosition);
    this.cursor.y = 0;

    for (let i = 0; i < R.bufferCount; i++) this._spawnNext();
  }

  /** Zeroes score/rings-passed for a new run without touching the current course layout. */
  restartRun() {
    this.score = 0;
    this.passed = 0;
  }

  _spawnNext() {
    this.courseHeading += (Math.random() * 2 - 1) * R.headingChangeMax;
    const spacing = THREE.MathUtils.lerp(R.spacingMin, R.spacingMax, Math.random());
    const dir = new THREE.Vector3(Math.sin(this.courseHeading), 0, -Math.cos(this.courseHeading));

    this.cursor.addScaledVector(dir, spacing);

    const ground = Math.max(terrainHeight(this.cursor.x, this.cursor.z), 0);
    const centerY = ground + R.clearance + (Math.random() * 2 - 1) * R.verticalVariation;
    const center = new THREE.Vector3(this.cursor.x, Math.max(centerY, ground + R.tubeRadius * 3), this.cursor.z);

    const ring = new Ring(this.scene, center, dir);
    this.rings.push(ring);
  }

  update(planePosition) {
    if (this.rings.length === 0) return;
    const ring = this.rings[0];

    const toPlane = planePosition.clone().sub(ring.center);
    const along = toPlane.dot(ring.axis);

    if (!ring._prevAlong && ring._prevAlong !== 0) ring._prevAlong = along;
    const prevAlong = ring._prevAlong ?? along;

    if (prevAlong < 0 && along >= 0) {
      const lateral = toPlane.clone().addScaledVector(ring.axis, -along).length();
      if (lateral < R.radius) {
        this.score += 1;
        this.passed += 1;
        this.onScore?.(this.score);
      } else {
        this.onMiss?.();
      }
      this._advance();
    } else if (Math.abs(along) > R.strayDistance) {
      this._reseedAhead(planePosition);
    } else {
      ring._prevAlong = along;
    }
  }

  _advance() {
    const ring = this.rings.shift();
    ring.dispose(this.scene);
    this._spawnNext();
  }

  _reseedAhead(planePosition) {
    for (const ring of this.rings) ring.dispose(this.scene);
    this.rings.length = 0;
    this.cursor.copy(planePosition);
    this.cursor.y = 0;
    for (let i = 0; i < R.bufferCount; i++) this._spawnNext();
  }

  dispose() {
    for (const ring of this.rings) ring.dispose(this.scene);
  }
}
