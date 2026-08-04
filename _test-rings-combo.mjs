import assert from 'node:assert/strict';
import * as THREE from 'three';
import { RingCourse } from './src/rings.js';
import { CONFIG } from './src/config.js';

function makeCourse() {
  const scene = new THREE.Scene();
  return new RingCourse(scene);
}

// --- Tier progression + score scaling ---
{
  const course = makeCourse();
  const incrementEvents = [];
  const tierUpEvents = [];
  const scoreEvents = [];
  course.onComboIncrement = (p) => incrementEvents.push(p);
  course.onMultiplierTierUp = (p) => tierUpEvents.push(p);
  course.onScore = (score, points, passed) => scoreEvents.push({ score, points, passed });

  // Directly exercise the pass path via the public update() using a plane positioned to
  // cross ring 0's plane dead-center, repeated for each ring in the pre-seeded buffer.
  const passes = CONFIG.rings.bufferCount; // course keeps re-seeding, pass this many times
  for (let i = 0; i < passes; i++) {
    const ring = course.rings[0];
    ring.kind = 'amber'; // this suite exercises amber-only behavior; rings spawn with a random kind
    const before = ring.center.clone().addScaledVector(ring.axis, -1);
    const after = ring.center.clone().addScaledVector(ring.axis, 1);
    course.update(before); // prime prevAlong on the negative side
    course.update(after); // cross to the positive side, dead-center -> a pass
  }

  assert.equal(course.combo, passes, `combo should equal passes (${passes})`);
  assert.equal(incrementEvents.length, passes, 'onComboIncrement should fire once per pass');
  assert.equal(scoreEvents.length, passes, 'onScore should fire once per pass');

  // tierThresholds: [2, 5, 9, 14] -> with 5 passes, tier-ups happen at combo 2 and combo 5
  assert.deepEqual(
    tierUpEvents.map((e) => e.multiplier),
    [2, 3],
    'multiplier should tier up to 2x at combo 2, 3x at combo 5 (within 5 passes)'
  );

  // points for the 5 passes: combo1->1x(1pt), combo2->2x(2pt), combo3->2x(2pt), combo4->2x(2pt), combo5->3x(3pt)
  assert.deepEqual(
    scoreEvents.map((e) => e.points),
    [1, 2, 2, 2, 3],
    'points per pass should scale with the multiplier active at that combo'
  );
  assert.equal(course.score, 1 + 2 + 2 + 2 + 3, 'score should be the sum of all points');
  assert.equal(course.bestComboRun, passes, 'bestComboRun should track the peak streak');
  assert.deepEqual(
    scoreEvents.map((e) => e.passed),
    [1, 2, 3, 4, 5],
    'onScore\'s 3rd arg should be the running total rings passed, for ring-count milestones'
  );

  console.log('rings-combo: tier progression + score scaling passed');
}

// --- breakCombo() is public, resets state, no-ops at zero, fires event with prior values ---
{
  const course = makeCourse();
  const breakEvents = [];
  course.onComboBreak = (p) => breakEvents.push(p);

  course.breakCombo('test-noop'); // combo is 0 -> must no-op
  assert.equal(breakEvents.length, 0, 'breakCombo on a zero combo must not fire an event');

  course.combo = 7;
  course.multiplier = 3;
  course.breakCombo('red-ring');
  assert.equal(course.combo, 0, 'combo resets to 0');
  assert.equal(course.multiplier, 1, 'multiplier resets to 1x');
  assert.equal(breakEvents.length, 1, 'breakCombo fires exactly once');
  assert.deepEqual(
    breakEvents[0],
    { reason: 'red-ring', brokenCombo: 7, brokenMultiplier: 3 },
    'break event carries the reason and the pre-break combo/multiplier'
  );

  console.log('rings-combo: breakCombo() public API passed');
}

// --- Miss via off-center crossing breaks the combo exactly once ---
{
  const course = makeCourse();
  course.combo = 3;
  course.multiplier = 2;
  let missCount = 0;
  let breakCount = 0;
  course.onMiss = () => missCount++;
  course.onComboBreak = () => breakCount++;

  const ring = course.rings[0];
  ring.kind = 'amber'; // this suite exercises amber-only behavior; rings spawn with a random kind
  // Cross the ring's plane, but far enough off-axis (beyond R.radius) to count as a miss.
  // Ring axes are always horizontal (spawned with y = 0), so crossing with world-up is
  // always well-defined and always exactly perpendicular to axis -- unlike a fixed guess
  // vector, this can't accidentally pick up an along-axis component from the ring's
  // randomized heading and mask the offset as a near-center pass.
  const lateral = new THREE.Vector3().crossVectors(ring.axis, new THREE.Vector3(0, 1, 0)).normalize();
  const before = ring.center.clone().addScaledVector(ring.axis, -1);
  const after = ring.center
    .clone()
    .addScaledVector(ring.axis, 1)
    .addScaledVector(lateral, CONFIG.rings.radius + 5);

  course.update(before);
  course.update(after);

  assert.equal(missCount, 1, 'onMiss should fire exactly once for an off-center crossing');
  assert.equal(breakCount, 1, 'the miss should break the combo exactly once');
  assert.equal(course.combo, 0, 'combo is reset after the miss');

  console.log('rings-combo: off-center-crossing miss passed');
}

// --- Abandoning a ring (straying past strayDistance without ever crossing its plane)
// must ALSO break the combo -- this is the bug fix. ---
{
  const course = makeCourse();
  course.combo = 4;
  course.multiplier = 2;
  let missCount = 0;
  let breakCount = 0;
  course.onMiss = () => missCount++;
  course.onComboBreak = () => breakCount++;

  const ring = course.rings[0];
  ring.kind = 'amber'; // this suite exercises amber-only behavior; rings spawn with a random kind
  // Stay on the negative side (never cross) but move far enough that |along| exceeds
  // strayDistance -- this is the "player turned away / abandoned the ring" path.
  const far = ring.center.clone().addScaledVector(ring.axis, -(CONFIG.rings.strayDistance + 50));

  course.update(far);

  assert.equal(missCount, 1, 'abandoning a ring without crossing its plane must fire onMiss');
  assert.equal(breakCount, 1, 'abandoning a ring must break the combo');
  assert.equal(course.combo, 0, 'combo is reset after abandoning the ring');

  console.log('rings-combo: abandoned-ring (stray) miss passed');
}

// --- restartRun() zeroes combo state without touching layout ---
{
  const course = makeCourse();
  course.combo = 5;
  course.multiplier = 3;
  course.bestComboRun = 5;
  const ringCountBefore = course.rings.length;

  course.restartRun();

  assert.equal(course.combo, 0);
  assert.equal(course.multiplier, 1);
  assert.equal(course.bestComboRun, 0);
  assert.equal(course.rings.length, ringCountBefore, 'restartRun must not touch the course layout');

  console.log('rings-combo: restartRun() passed');
}

// --- Optional timeout: decays the combo if enabled and no ring passed within N seconds ---
{
  const course = makeCourse();
  course.combo = 5;
  course.multiplier = 3;
  let breakCount = 0;
  let breakReason = null;
  course.onComboBreak = (p) => { breakCount++; breakReason = p.reason; };

  const originalEnabled = CONFIG.combo.timeout.enabled;
  const originalSeconds = CONFIG.combo.timeout.seconds;
  CONFIG.combo.timeout.enabled = true;
  CONFIG.combo.timeout.seconds = 1;

  course._lastPassTime = course._clockNow() - 2000; // 2s ago, past the 1s timeout
  // Nudge the plane slightly (still approaching, well short of a crossing or a stray
  // discard) so update() runs its per-frame bookkeeping -- including the timeout check --
  // without resolving the ring itself.
  const ring = course.rings[0];
  const stillApproaching = ring.center.clone().addScaledVector(ring.axis, -50);
  course.update(stillApproaching);

  assert.equal(breakCount, 1, 'an expired timeout should break the combo when enabled');
  assert.equal(breakReason, 'timeout', 'the break reason should be "timeout"');
  assert.equal(course.combo, 0, 'combo is reset after a timeout break');

  CONFIG.combo.timeout.enabled = originalEnabled;
  CONFIG.combo.timeout.seconds = originalSeconds;

  console.log('rings-combo: timeout decay (when enabled) passed');
}

// --- Timeout stays OFF by default: a stale _lastPassTime must NOT break the combo ---
{
  const course = makeCourse();
  course.combo = 5;
  course.multiplier = 3;
  let breakCount = 0;
  course.onComboBreak = () => breakCount++;

  assert.equal(CONFIG.combo.timeout.enabled, false, 'CONFIG.combo.timeout.enabled must default to false');
  course._lastPassTime = course._clockNow() - 999999;
  const ring = course.rings[0];
  const stillApproaching = ring.center.clone().addScaledVector(ring.axis, -50);
  course.update(stillApproaching);

  assert.equal(breakCount, 0, 'timeout must not fire while CONFIG.combo.timeout.enabled is false');

  console.log('rings-combo: timeout stays dormant by default passed');
}

console.log('rings-combo: all assertions passed');
