import assert from 'node:assert/strict';
import * as THREE from 'three';
import { RingCourse } from './src/rings.js';
import { CONFIG } from './src/config.js';

function makeCourse() {
  const scene = new THREE.Scene();
  return new RingCourse(scene);
}

function crossRingCenter(course, ring) {
  const before = ring.center.clone().addScaledVector(ring.axis, -1);
  const after = ring.center.clone().addScaledVector(ring.axis, 1);
  course.update(before);
  course.update(after);
}

function crossRingOffCenter(course, ring) {
  const lateral = new THREE.Vector3().crossVectors(ring.axis, new THREE.Vector3(0, 1, 0)).normalize();
  const before = ring.center.clone().addScaledVector(ring.axis, -1);
  const after = ring.center
    .clone()
    .addScaledVector(ring.axis, 1)
    .addScaledVector(lateral, CONFIG.rings.radius + 5);
  course.update(before);
  course.update(after);
}

// --- Flying through a special ring's center, unshielded, grants a shield (not points) and bumps combo ---
{
  const course = makeCourse();
  course.combo = 3;
  course.multiplier = 2;
  course.score = 10;
  let hitEvents = [];
  course.onSpecialRingHit = (p) => hitEvents.push(p);
  let scoreEvents = 0;
  course.onScore = () => scoreEvents++;

  const ring = course.rings[0];
  ring.kind = 'special';
  crossRingCenter(course, ring);

  const S = CONFIG.specialRings;
  assert.equal(hitEvents.length, 1, 'onSpecialRingHit should fire exactly once');
  assert.equal(course.score, 10, 'no points awarded while still building the shield stack');
  assert.equal(scoreEvents, 0, 'onScore must not fire for a shield-only hit (no "+0" toast)');
  assert.equal(course.combo, 3 + S.comboBonus, 'combo bumped by comboBonus');
  assert.equal(course.shields, 1, 'passing a special ring grants a shield');
  assert.equal(hitEvents[0].points, 0, 'payload reports zero points for a shield-only hit');
  assert.equal(hitEvents[0].shields, 1, 'payload reports the current shield count');

  console.log('special-rings: passing a special ring (unshielded) grants a shield + combo, no points -- passed');
}

// --- Shields stack up to maxShields; only once full does a hit pay out bonus points instead ---
{
  const course = makeCourse();
  course.multiplier = 2;
  course.score = 10;
  const S = CONFIG.specialRings;
  assert.equal(S.maxShields, 2, 'this test assumes maxShields is 2');

  // Each pass shifts the hit ring out of course.rings and spawns a fresh one in its place
  // (see RingCourse._passRing/_hitSpecialRing callers), so rings[0] must be re-fetched --
  // and re-tagged 'special' -- before every crossing, not reused across iterations.
  course.rings[0].kind = 'special';
  crossRingCenter(course, course.rings[0]); // 1st hit: 0 -> 1 shield
  assert.equal(course.shields, 1, 'first hit stacks the first shield');
  assert.equal(course.score, 10, 'still no points at 1 shield');

  course.rings[0].kind = 'special';
  crossRingCenter(course, course.rings[0]); // 2nd hit: 1 -> 2 shields (maxed)
  assert.equal(course.shields, 2, 'second hit stacks the second shield, reaching maxShields');
  assert.equal(course.score, 10, 'still no points once the stack is exactly at max');

  const multiplierAtThirdHit = course.multiplier;
  course.rings[0].kind = 'special';
  crossRingCenter(course, course.rings[0]); // 3rd hit: already maxed -> pays out points instead
  assert.equal(course.shields, 2, 'a further hit does not overflow past maxShields');
  assert.equal(
    course.score,
    10 + S.bonusPoints * multiplierAtThirdHit,
    'once maxed, a hit banks bonus points (at the multiplier active going into that hit) instead of a wasted shield'
  );

  console.log('special-rings: shields stack to maxShields before bonus points ever pay out -- passed');
}

// --- Missing/avoiding a special ring is a silent no-op: no penalty, no combo break ---
{
  const course = makeCourse();
  course.combo = 4;
  course.multiplier = 2;
  let hitEvents = 0;
  let breakEvents = 0;
  let missEvents = 0;
  course.onSpecialRingHit = () => hitEvents++;
  course.onComboBreak = () => breakEvents++;
  course.onMiss = () => missEvents++;

  const ring = course.rings[0];
  ring.kind = 'special';
  crossRingOffCenter(course, ring);

  assert.equal(hitEvents, 0, 'avoiding a special ring must not fire onSpecialRingHit');
  assert.equal(breakEvents, 0, 'avoiding a special ring must not break the combo');
  assert.equal(missEvents, 0, 'avoiding a special ring must not fire onMiss');
  assert.equal(course.combo, 4, 'combo must be untouched by avoiding a special ring');
  assert.equal(course.shields, 0, 'avoiding a special ring must not grant a shield');

  console.log('special-rings: avoiding a special ring is a no-op -- passed');
}

// --- Abandoning a special ring past strayDistance is also a no-op ---
{
  const course = makeCourse();
  course.combo = 4;
  let breakEvents = 0;
  let missEvents = 0;
  course.onComboBreak = () => breakEvents++;
  course.onMiss = () => missEvents++;

  const ring = course.rings[0];
  ring.kind = 'special';
  const far = ring.center.clone().addScaledVector(ring.axis, -(CONFIG.rings.strayDistance + 50));
  course.update(far);

  assert.equal(breakEvents, 0, 'abandoning a special ring must not break the combo');
  assert.equal(missEvents, 0, 'abandoning a special ring must not fire onMiss');
  assert.equal(course.combo, 4, 'combo must be untouched by abandoning a special ring');

  console.log('special-rings: abandoning a special ring (stray) is a no-op -- passed');
}

// --- Shield absorbs the next break (miss) instead of resetting combo, decrements the
// stack by one (not fully cleared), fires onShieldConsumed not onComboBreak ---
{
  const course = makeCourse();
  course.combo = 5;
  course.multiplier = 3;
  course.shields = 2;
  let breakEvents = 0;
  let shieldEvents = [];
  course.onComboBreak = () => breakEvents++;
  course.onShieldConsumed = (p) => shieldEvents.push(p);

  course._missRing();

  assert.equal(breakEvents, 0, 'a shielded break must not fire onComboBreak');
  assert.equal(shieldEvents.length, 1, 'onShieldConsumed should fire exactly once');
  assert.equal(shieldEvents[0].reason, 'miss', 'shield-consumed payload carries the break reason');
  assert.equal(shieldEvents[0].shields, 1, 'shield-consumed payload reports the count remaining after this one');
  assert.equal(course.combo, 5, 'combo must be untouched when a shield absorbs the break');
  assert.equal(course.multiplier, 3, 'multiplier must be untouched when a shield absorbs the break');
  assert.equal(course.shields, 1, 'one shield is consumed off the stack, one remains');

  console.log('special-rings: shield absorbs a miss break, combo untouched, one shield consumed off the stack -- passed');
}

// --- Shield also absorbs a red-ring hit ---
{
  const course = makeCourse();
  course.combo = 5;
  course.multiplier = 3;
  course.shields = 1;
  let breakEvents = 0;
  let shieldEvents = 0;
  let redRingHitEvents = 0;
  course.onComboBreak = () => breakEvents++;
  course.onShieldConsumed = () => shieldEvents++;
  course.onRedRingHit = () => redRingHitEvents++;

  const ring = course.rings[0];
  ring.kind = 'red';
  crossRingCenter(course, ring);

  assert.equal(redRingHitEvents, 1, 'onRedRingHit still fires even when the break is absorbed');
  assert.equal(breakEvents, 0, 'a shielded red-ring hit must not fire onComboBreak');
  assert.equal(shieldEvents, 1, 'onShieldConsumed should fire exactly once');
  assert.equal(course.combo, 5, 'combo must be untouched when a shield absorbs a red-ring hit');
  assert.equal(course.shields, 0, 'the shield is consumed');

  console.log('special-rings: shield absorbs a red-ring hit, combo untouched -- passed');
}

// --- A special ring hit while already at maxShields does not overflow the stack, and each
// consumption removes exactly one shield until the stack is empty ---
{
  const course = makeCourse();
  course.shields = CONFIG.specialRings.maxShields;

  course.rings[0].kind = 'special';
  crossRingCenter(course, course.rings[0]);

  assert.equal(course.shields, CONFIG.specialRings.maxShields, 'a hit at max shields must not overflow the stack');

  // Consume both shields one at a time -- each break absorbs exactly one.
  course.combo = 2;
  let breakEvents = 0;
  course.onComboBreak = () => breakEvents++;
  course._missRing();
  assert.equal(breakEvents, 0, 'first break absorbed by a shield');
  assert.equal(course.shields, 1, 'stack drops from 2 to 1 after one consumption');

  course.combo = 2;
  course._missRing();
  assert.equal(breakEvents, 0, 'second break also absorbed by the remaining shield');
  assert.equal(course.shields, 0, 'stack drops from 1 to 0 after the second consumption');

  course.combo = 2;
  course._missRing();
  assert.equal(breakEvents, 1, 'with no shields left, the next break resets the combo normally');

  console.log('special-rings: shield stack caps at maxShields and is consumed one at a time -- passed');
}

// --- comboBonus can push the multiplier tier up, firing onMultiplierTierUp ---
{
  const course = makeCourse();
  course.combo = CONFIG.combo.tierThresholds[0] - CONFIG.specialRings.comboBonus;
  course.multiplier = 1;
  let tierUps = [];
  course.onMultiplierTierUp = (p) => tierUps.push(p);

  const ring = course.rings[0];
  ring.kind = 'special';
  crossRingCenter(course, ring);

  assert.equal(tierUps.length, 1, 'onMultiplierTierUp should fire when comboBonus crosses a tier threshold');

  console.log('special-rings: comboBonus can trigger a multiplier tier-up -- passed');
}

// --- Hit-test radius is CONFIG.rings.radius regardless of the special ring's thicker tube ---
{
  const course = makeCourse();
  let hitCount = 0;
  course.onSpecialRingHit = () => hitCount++;

  const ring = course.rings[0];
  ring.kind = 'special';
  const lateral = new THREE.Vector3().crossVectors(ring.axis, new THREE.Vector3(0, 1, 0)).normalize();

  const beforeIn = ring.center.clone().addScaledVector(ring.axis, -1);
  const afterIn = ring.center
    .clone()
    .addScaledVector(ring.axis, 1)
    .addScaledVector(lateral, CONFIG.rings.radius - 1);
  course.update(beforeIn);
  course.update(afterIn);
  assert.equal(hitCount, 1, 'crossing just inside CONFIG.rings.radius must register as a hit');

  const course2 = makeCourse();
  let hitCount2 = 0;
  course2.onSpecialRingHit = () => hitCount2++;
  const ring2 = course2.rings[0];
  ring2.kind = 'special';
  const lateral2 = new THREE.Vector3().crossVectors(ring2.axis, new THREE.Vector3(0, 1, 0)).normalize();
  const beforeOut = ring2.center.clone().addScaledVector(ring2.axis, -1);
  const afterOut = ring2.center
    .clone()
    .addScaledVector(ring2.axis, 1)
    .addScaledVector(lateral2, CONFIG.rings.radius + 1);
  course2.update(beforeOut);
  course2.update(afterOut);
  assert.equal(hitCount2, 0, 'crossing just outside CONFIG.rings.radius must register as avoided');

  console.log('special-rings: hit-test radius is CONFIG.rings.radius, independent of tubeScale -- passed');
}

// --- Spawn distribution: three-way mutual exclusivity, each kind roughly matches its
// steady-state rate (not the raw spawnChance -- the no-back-to-back rule for each of
// red/special means neither can immediately repeat, so their true long-run fractions sit
// a bit below their configured chance). A large sample size keeps this tight and stable. ---
{
  const course = makeCourse();
  const samples = 20000;
  const counts = { amber: 0, red: 0, special: 0 };
  for (let i = 0; i < samples; i++) {
    course._spawnNext();
    const kind = course.rings[course.rings.length - 1].kind;
    assert.ok(kind in counts, `spawned ring kind must be one of amber/red/special, got "${kind}"`);
    counts[kind]++;
  }

  const observedSpecial = counts.special / samples;
  const expectedSpecial = CONFIG.specialRings.spawnChance / (1 + CONFIG.specialRings.spawnChance);
  assert.ok(
    Math.abs(observedSpecial - expectedSpecial) < 0.01,
    `observed special fraction ${observedSpecial} should be within 0.01 of the steady-state rate ${expectedSpecial.toFixed(3)}`
  );

  const observedRed = counts.red / samples;
  const p = CONFIG.redRings.spawnChance;
  const expectedRed = p / (1 + p);
  assert.ok(
    Math.abs(observedRed - expectedRed) < 0.015,
    `observed red fraction ${observedRed} should be within 0.015 of the steady-state rate ${expectedRed.toFixed(3)} (unaffected by special)`
  );

  console.log(
    `special-rings: spawn distribution amber=${counts.amber} red=${counts.red} special=${counts.special} -- passed`
  );
}

console.log('special-rings: all assertions passed');
