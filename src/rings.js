import * as THREE from 'three';
import { CONFIG } from './config.js';
import { terrainHeight } from './terrain.js';
import { multiplierForCombo } from './comboMath.js';

const R = CONFIG.rings;

function buildRingMesh(kind) {
  const group = new THREE.Group();
  const RR = CONFIG.redRings;
  const SR = CONFIG.specialRings;

  let color = CONFIG.colors.accent;
  let tubeRadius = R.tubeRadius;
  let emissiveIntensity = R.emissiveIntensity;
  if (kind === 'red') {
    color = RR.color;
    tubeRadius = R.tubeRadius * RR.tubeScale;
    emissiveIntensity = RR.emissiveIntensity;
  } else if (kind === 'special') {
    color = SR.color;
    tubeRadius = R.tubeRadius * SR.tubeScale;
    emissiveIntensity = SR.emissiveIntensity;
  }

  // Bloom (see postfx.js) now provides the glow around the emissive core, so there's
  // no need for a separate fake additive halo mesh.
  const coreGeo = new THREE.TorusGeometry(R.radius, tubeRadius, R.radialSegments, R.tubularSegments);
  const coreMat = new THREE.MeshStandardMaterial({
    color,
    emissive: color,
    emissiveIntensity,
    metalness: R.metalness,
    roughness: R.roughness,
    toneMapped: false,
  });
  const core = new THREE.Mesh(coreGeo, coreMat);
  group.add(core);

  return { group, geometries: [coreGeo], materials: [coreMat] };
}

class Ring {
  constructor(scene, center, axis, kind = 'amber') {
    const built = buildRingMesh(kind);
    this.group = built.group;
    this._geometries = built.geometries;
    this._materials = built.materials;

    this.kind = kind;
    this.center = center.clone();
    this.axis = axis.clone().normalize();

    this.group.position.copy(this.center);
    this.group.lookAt(this.center.clone().add(this.axis));
    scene.add(this.group);

    this.resolved = false;
  }

  /** Animates the hazard-light pulse for red rings and the sparkle/breathe shimmer for
   *  special rings; no-op for amber. Purely cosmetic -- group.scale breathing never
   *  touches R.radius, so it can't affect hit detection. */
  update(now) {
    if (this.kind === 'red') {
      const RR = CONFIG.redRings;
      const pulse = RR.emissiveIntensity + Math.sin(now * 0.001 * RR.pulseSpeed) * RR.pulseAmount;
      this._materials[0].emissiveIntensity = Math.max(pulse, 0.2);
    } else if (this.kind === 'special') {
      const SR = CONFIG.specialRings;
      const t = now * 0.001;
      const sparkle =
        Math.sin(t * SR.pulseSpeed) * SR.pulseAmount + Math.sin(t * SR.pulseSpeed * 2.7) * SR.pulseAmount * 0.4;
      this._materials[0].emissiveIntensity = Math.max(SR.emissiveIntensity + sparkle, 0.3);
      this.group.scale.setScalar(1 + Math.sin(t * SR.pulseSpeed * 0.5) * SR.scaleBreathe);
    }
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
    this.onComboIncrement = null;
    this.onComboBreak = null;
    this.onRedRingHit = null;
    this.onSpecialRingHit = null;
    this.onShieldConsumed = null;
    this.onMultiplierTierUp = null;
    this.reset(new THREE.Vector3(0, 140, 0), 0);
  }

  reset(startPosition, startHeading) {
    for (const ring of this.rings) ring.dispose(this.scene);
    this.rings.length = 0;

    this.score = 0;
    this.passed = 0;
    this.combo = 0;
    this.multiplier = 1;
    this.bestComboRun = 0;
    this.shields = 0;
    this._lastPassTime = this._clockNow();
    this.courseHeading = startHeading;
    this.cursor.copy(startPosition);
    this.cursor.y = 0;

    for (let i = 0; i < R.bufferCount; i++) this._spawnNext();
  }

  /** Zeroes score/rings-passed for a new run without touching the current course layout. */
  restartRun() {
    this.score = 0;
    this.passed = 0;
    this.combo = 0;
    this.multiplier = 1;
    this.bestComboRun = 0;
    this.shields = 0;
    this._lastPassTime = this._clockNow();
  }

  _spawnNext() {
    this.courseHeading += (Math.random() * 2 - 1) * R.headingChangeMax;
    const spacing = THREE.MathUtils.lerp(R.spacingMin, R.spacingMax, Math.random());
    const dir = new THREE.Vector3(Math.sin(this.courseHeading), 0, -Math.cos(this.courseHeading));

    this.cursor.addScaledVector(dir, spacing);

    const ground = Math.max(terrainHeight(this.cursor.x, this.cursor.z), 0);
    const centerY = ground + R.clearance + (Math.random() * 2 - 1) * R.verticalVariation;
    const center = new THREE.Vector3(this.cursor.x, Math.max(centerY, ground + R.minGroundClearance), this.cursor.z);

    // Never place two red (or two special) rings back to back -- roll each only if the
    // most recently spawned ring wasn't already that kind. One roll, mutually exclusive
    // ranges: special claims the rarest slice first, red the next, amber the rest.
    const prevKind = this.rings[this.rings.length - 1]?.kind;
    const roll = Math.random();
    let kind = 'amber';
    if (prevKind !== 'special' && roll < CONFIG.specialRings.spawnChance) {
      kind = 'special';
    } else if (prevKind !== 'red' && roll < CONFIG.specialRings.spawnChance + CONFIG.redRings.spawnChance) {
      kind = 'red';
    }
    const ring = new Ring(this.scene, center, dir, kind);
    this.rings.push(ring);
  }

  update(planePosition) {
    if (this.rings.length === 0) return;
    for (const r of this.rings) r.update(this._clockNow());

    const ring = this.rings[0];

    const toPlane = planePosition.clone().sub(ring.center);
    const along = toPlane.dot(ring.axis);

    if (!ring._prevAlong && ring._prevAlong !== 0) ring._prevAlong = along;
    const prevAlong = ring._prevAlong ?? along;

    if (prevAlong < 0 && along >= 0) {
      const lateral = toPlane.clone().addScaledVector(ring.axis, -along).length();
      const throughCenter = lateral < R.radius;
      if (ring.kind === 'red') {
        if (throughCenter) this._hitRedRing(ring);
        // else: avoided -- red rings are obstacles to dodge, not gates to miss.
      } else if (ring.kind === 'special') {
        if (throughCenter) this._hitSpecialRing(ring);
        // else: missed -- neutral, same as avoiding a red ring, not a mistake.
      } else if (throughCenter) {
        this._passRing();
      } else {
        this._missRing();
      }
      this._advance();
    } else if (Math.abs(along) > R.strayDistance) {
      // Player strayed/turned away without ever crossing this ring's plane. For amber
      // this is an abandoned attempt (counts as a miss, same as flying through
      // off-center) -- otherwise a player could dodge a combo break just by veering away
      // instead of flying through. For red/special it's just avoiding a hazard/bonus --
      // no penalty either way. Only the front, in-progress ring counts as "attempted" --
      // the rest of the discarded buffer never was.
      if (ring.kind !== 'red' && ring.kind !== 'special') this._missRing();
      this._reseedAhead(planePosition);
    } else {
      ring._prevAlong = along;
    }

    this._updateComboTimeout();
  }

  _passRing() {
    this.combo += 1;
    const newMultiplier = multiplierForCombo(this.combo, CONFIG.combo);
    const tierRose = newMultiplier > this.multiplier;
    this.multiplier = newMultiplier;

    const points = CONFIG.combo.basePoints * this.multiplier;
    this.score += points;
    this.passed += 1;
    this.bestComboRun = Math.max(this.bestComboRun, this.combo);
    this._lastPassTime = this._clockNow();

    this.onScore?.(this.score, points, this.passed);
    this.onComboIncrement?.({ combo: this.combo, multiplier: this.multiplier, points });
    if (tierRose) this.onMultiplierTierUp?.({ multiplier: this.multiplier });
  }

  _missRing() {
    this.onMiss?.();
    this.breakCombo('miss');
  }

  /** Flying through a red hazard ring: no score change, just breaks the streak (the same
   *  public breakCombo() amber misses use) plus a distinct event so other features (sound,
   *  screen flash, and future ones) can react to a hit specifically. */
  _hitRedRing(ring) {
    this.onRedRingHit?.({ position: ring.center.clone() });
    this.breakCombo('redRing');
  }

  /** Flying through a special reward ring: an optional combo-streak bump plus, by reward
   *  priority, EITHER a stacked combo shield (protection first, up to maxShields) OR --
   *  only once already fully shielded -- bonus points scaled by the current multiplier
   *  like a normal ring pass. Never both from the same hit, and never breaks the combo. */
  _hitSpecialRing(ring) {
    const S = CONFIG.specialRings;
    let points = 0;

    if (S.grantsShield && this.shields < S.maxShields) {
      this.shields += 1;
    } else {
      points = S.bonusPoints * this.multiplier;
      this.score += points;
    }

    if (S.comboBonus) {
      this.combo += S.comboBonus;
      const newMultiplier = multiplierForCombo(this.combo, CONFIG.combo);
      const tierRose = newMultiplier > this.multiplier;
      this.multiplier = newMultiplier;
      if (tierRose) this.onMultiplierTierUp?.({ multiplier: this.multiplier });
    }

    // Only a real scoring event (points > 0) reports through onScore -- a shield-only hit
    // shouldn't pop a "+0" score toast, and onSpecialRingHit below already covers its
    // sound/flash/shield-indicator feedback on its own.
    if (points > 0) this.onScore?.(this.score, points, this.passed);
    this.onSpecialRingHit?.({ position: ring.center.clone(), points, shields: this.shields });
  }

  /** Public so red/special rings can break the combo directly. No-ops at zero combo so an
   *  already-broken streak doesn't fire redundant break events/sounds. If a combo shield is
   *  held (see _hitSpecialRing), it absorbs this break instead: one shield off the stack is
   *  consumed and combo/multiplier are left untouched, firing onShieldConsumed instead of
   *  onComboBreak so callers never see both events for the same break. */
  breakCombo(reason) {
    if (this.combo === 0) return;
    if (this.shields > 0) {
      this.shields -= 1;
      this.onShieldConsumed?.({ reason, shields: this.shields });
      return;
    }
    const brokenCombo = this.combo;
    const brokenMultiplier = this.multiplier;
    this.combo = 0;
    this.multiplier = 1;
    this.onComboBreak?.({ reason, brokenCombo, brokenMultiplier });
  }

  /** Dormant unless CONFIG.combo.timeout.enabled -- decays the combo if no ring has been
   *  passed within timeout.seconds, so a chill exploring player isn't punished by default. */
  _updateComboTimeout() {
    const T = CONFIG.combo.timeout;
    if (!T.enabled || this.combo === 0) return;
    if (this._clockNow() - this._lastPassTime > T.seconds * 1000) {
      this.breakCombo('timeout');
    }
  }

  _clockNow() {
    return typeof performance !== 'undefined' ? performance.now() : Date.now();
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
