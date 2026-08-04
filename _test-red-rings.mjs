import assert from 'node:assert/strict';
import * as THREE from 'three';
import { RingCourse } from './src/rings.js';
import { CONFIG } from './src/config.js';

function makeCourse() {
  const scene = new THREE.Scene();
  return new RingCourse(scene);
}

// --- Flying through a red ring's center breaks the combo via onRedRingHit + breakCombo, no score change ---
{
  const course = makeCourse();
  course.combo = 4;
  course.multiplier = 2;
  course.score = 10;
  let redRingHitEvents = [];
  let breakEvents = [];
  course.onRedRingHit = (p) => redRingHitEvents.push(p);
  course.onComboBreak = (p) => breakEvents.push(p);

  const ring = course.rings[0];
  ring.kind = 'red';
  const before = ring.center.clone().addScaledVector(ring.axis, -1);
  const after = ring.center.clone().addScaledVector(ring.axis, 1);
  course.update(before);
  course.update(after);

  assert.equal(redRingHitEvents.length, 1, 'onRedRingHit should fire exactly once');
  assert.ok(redRingHitEvents[0].position.equals(ring.center), 'onRedRingHit payload carries the ring center');
  assert.equal(breakEvents.length, 1, 'breakCombo should fire exactly once');
  assert.equal(breakEvents[0].reason, 'redRing', 'break reason should be "redRing"');
  assert.equal(course.combo, 0, 'combo resets to 0');
  assert.equal(course.score, 10, 'score must be unchanged by a red-ring hit');

  console.log('red-rings: flying through a red ring hits + breaks combo, no score change -- passed');
}

// --- Avoiding a red ring (off-center crossing) is a silent no-op ---
{
  const course = makeCourse();
  course.combo = 4;
  course.multiplier = 2;
  let redRingHitEvents = 0;
  let breakEvents = 0;
  let missEvents = 0;
  course.onRedRingHit = () => redRingHitEvents++;
  course.onComboBreak = () => breakEvents++;
  course.onMiss = () => missEvents++;

  const ring = course.rings[0];
  ring.kind = 'red';
  const lateral = new THREE.Vector3().crossVectors(ring.axis, new THREE.Vector3(0, 1, 0)).normalize();
  const before = ring.center.clone().addScaledVector(ring.axis, -1);
  const after = ring.center
    .clone()
    .addScaledVector(ring.axis, 1)
    .addScaledVector(lateral, CONFIG.rings.radius + 5);

  course.update(before);
  course.update(after);

  assert.equal(redRingHitEvents, 0, 'avoiding a red ring must not fire onRedRingHit');
  assert.equal(breakEvents, 0, 'avoiding a red ring must not break the combo');
  assert.equal(missEvents, 0, 'avoiding a red ring must not fire onMiss');
  assert.equal(course.combo, 4, 'combo must be untouched by avoiding a red ring');

  console.log('red-rings: avoiding a red ring (off-center crossing) is a no-op -- passed');
}

// --- Abandoning a red ring past strayDistance (never crossing its plane) is also a no-op ---
{
  const course = makeCourse();
  course.combo = 4;
  course.multiplier = 2;
  let breakEvents = 0;
  let missEvents = 0;
  course.onComboBreak = () => breakEvents++;
  course.onMiss = () => missEvents++;

  const ring = course.rings[0];
  ring.kind = 'red';
  const far = ring.center.clone().addScaledVector(ring.axis, -(CONFIG.rings.strayDistance + 50));
  course.update(far);

  assert.equal(breakEvents, 0, 'abandoning a red ring must not break the combo');
  assert.equal(missEvents, 0, 'abandoning a red ring must not fire onMiss');
  assert.equal(course.combo, 4, 'combo must be untouched by abandoning a red ring');

  console.log('red-rings: abandoning a red ring (stray) is a no-op -- passed');
}

// --- Hit-test radius is CONFIG.rings.radius regardless of the red ring's thicker tube ---
{
  const course = makeCourse();
  let hitCount = 0;
  course.onRedRingHit = () => hitCount++;

  const ring = course.rings[0];
  ring.kind = 'red';
  const lateral = new THREE.Vector3().crossVectors(ring.axis, new THREE.Vector3(0, 1, 0)).normalize();

  // Just inside the shared radius -- counts as a hit.
  const beforeIn = ring.center.clone().addScaledVector(ring.axis, -1);
  const afterIn = ring.center
    .clone()
    .addScaledVector(ring.axis, 1)
    .addScaledVector(lateral, CONFIG.rings.radius - 1);
  course.update(beforeIn);
  course.update(afterIn);
  assert.equal(hitCount, 1, 'crossing just inside CONFIG.rings.radius must register as a hit');

  // Reset for a fresh ring, just outside the shared radius -- counts as avoided.
  const course2 = makeCourse();
  let hitCount2 = 0;
  course2.onRedRingHit = () => hitCount2++;
  const ring2 = course2.rings[0];
  ring2.kind = 'red';
  const lateral2 = new THREE.Vector3().crossVectors(ring2.axis, new THREE.Vector3(0, 1, 0)).normalize();
  const beforeOut = ring2.center.clone().addScaledVector(ring2.axis, -1);
  const afterOut = ring2.center
    .clone()
    .addScaledVector(ring2.axis, 1)
    .addScaledVector(lateral2, CONFIG.rings.radius + 1);
  course2.update(beforeOut);
  course2.update(afterOut);
  assert.equal(hitCount2, 0, 'crossing just outside CONFIG.rings.radius must register as avoided');

  console.log('red-rings: hit-test radius is CONFIG.rings.radius, independent of tubeScale -- passed');
}

// --- Spawn distribution roughly matches the steady-state rate implied by CONFIG.redRings.spawnChance ---
// The raw spawnChance isn't the observed rate: the no-back-to-back-red rule means a red
// can never immediately follow a red, so the true steady-state fraction converges to
// p/(1+p), not p itself (~0.18 for p=0.22, not 0.22). A large sample size keeps the
// tolerance tight around that true mean instead of the naive (and flaky) comparison
// against the raw config value.
{
  const course = makeCourse();
  const samples = 10000;
  let redCount = 0;
  for (let i = 0; i < samples; i++) {
    course._spawnNext();
    if (course.rings[course.rings.length - 1].kind === 'red') redCount++;
  }
  const observed = redCount / samples;
  const p = CONFIG.redRings.spawnChance;
  const expected = p / (1 + p);
  assert.ok(
    Math.abs(observed - expected) < 0.02,
    `observed red fraction ${observed} should be within 0.02 of the steady-state rate ${expected.toFixed(3)} (spawnChance=${p})`
  );

  console.log(`red-rings: spawn distribution ~${observed.toFixed(3)} vs steady-state ${expected.toFixed(3)} -- passed`);
}

console.log('red-rings: all assertions passed');
