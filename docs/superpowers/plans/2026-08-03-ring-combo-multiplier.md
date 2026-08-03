# Ring Combo/Multiplier System Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a combo/multiplier scoring system (streak-scaled score multiplier, escalating HUD badge, rising chime pitch, break feedback, best-combo persistence) to the ring-flying gameplay in this Three.js flight game, without touching flight physics, terrain, collision, or ring spawn/pass geometry.

**Architecture:** Combo state (`combo`, `multiplier`, `bestComboRun`) lives on `RingCourse` (src/rings.js) next to the existing `score`/`passed` fields, using the same "public assignable callback" pattern already used for `onScore`/`onMiss` (`onComboIncrement`, `onComboBreak`, `onMultiplierTierUp`), plus a public `breakCombo(reason)` method future red rings can call directly. A new pure module `src/comboMath.js` holds the streak→multiplier calculation so it's usable (and testable) without pulling in THREE/DOM. `FlightScene` forwards the new callbacks the same way it forwards existing ones; `main.js` wires them to `UI`; `UI`/`Hud` render the badge and trigger tier-scaled sound.

**Tech Stack:** Vanilla JS (ES modules), Three.js, vanilla CSS, WebAudio (via existing `SoundEngine`). No test framework is configured in this repo — verification uses plain Node ESM scripts for pure logic (matching what Node can run without a DOM) and a Playwright script against the Vite dev server for DOM/audio-dependent behavior, following the existing repo convention of root-level `_test-*.cjs`/`.mjs` verification scripts (see `_test-fixes.cjs`, which is committed to git, not a scratch file).

## Global Constraints

- Do not change flight physics, terrain generation, collision detection, or ring spawn/pass geometry — this is scoring + UI only, with one narrow exception (see Task 2).
- All new tunables live in `CONFIG.combo` in `src/config.js`.
- `tierThresholds: [2, 5, 9, 14]` (multiplier 2x/3x/4x/5x), `maxMultiplier: 5`, `basePoints: 1`.
- `CONFIG.combo.timeout` must default to `{ enabled: false, seconds: 12 }` — stays OFF, dormant.
- `CONFIG.combo.hudPlacement` must default to `'score'`, with `'reticle'` as the other valid value.
- `breakCombo(reason)` on `RingCourse` must stay public so future red/special ring code can call it.
- Respect `prefers-reduced-motion` for all new animations, following the existing pattern in `src/style.css`'s `@media (prefers-reduced-motion: reduce)` block (disable the animation, don't just shorten it).
- Respect the existing mute toggle for all new sounds (via `SoundEngine`'s existing muted-check in `_tone`/`_noise` — no new plumbing needed).
- Score never decreases; a miss/break only resets the streak/multiplier, never subtracts points.

---

### Task 1: `comboMath.js` pure multiplier calculation + `CONFIG.combo`

**Files:**
- Create: `src/comboMath.js`
- Modify: `src/config.js:163-175` (rings block) — add a new `combo` block after it
- Test: `_test-combo-math.mjs` (repo root)

**Interfaces:**
- Produces: `multiplierForCombo(combo: number, comboConfig: { tierThresholds: number[], maxMultiplier: number }): number` — pure function, no side effects, no THREE/DOM dependency. Used by Task 2 (`rings.js`) and Task 6 (`gameover.js`).

- [ ] **Step 1: Write the failing test**

Create `_test-combo-math.mjs`:

```js
import assert from 'node:assert/strict';
import { multiplierForCombo } from './src/comboMath.js';

const cfg = { tierThresholds: [2, 5, 9, 14], maxMultiplier: 5 };

assert.equal(multiplierForCombo(0, cfg), 1, 'combo 0 -> 1x');
assert.equal(multiplierForCombo(1, cfg), 1, 'combo 1 -> still 1x (below first threshold)');
assert.equal(multiplierForCombo(2, cfg), 2, 'combo 2 -> 2x (first threshold)');
assert.equal(multiplierForCombo(4, cfg), 2, 'combo 4 -> still 2x');
assert.equal(multiplierForCombo(5, cfg), 3, 'combo 5 -> 3x');
assert.equal(multiplierForCombo(9, cfg), 4, 'combo 9 -> 4x');
assert.equal(multiplierForCombo(14, cfg), 5, 'combo 14 -> 5x (cap)');
assert.equal(multiplierForCombo(100, cfg), 5, 'combo 100 -> still capped at 5x');

console.log('comboMath: all assertions passed');
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node _test-combo-math.mjs`
Expected: FAIL — `Cannot find module './src/comboMath.js'` (module doesn't exist yet).

- [ ] **Step 3: Write `src/comboMath.js`**

```js
/**
 * Pure streak -> multiplier mapping, kept free of THREE/DOM dependencies so it's usable
 * (and testable) from anywhere: RingCourse's live scoring and the best-combo display on
 * the menu/game-over screens both need it.
 */
export function multiplierForCombo(combo, comboConfig) {
  let multiplier = 1;
  for (const threshold of comboConfig.tierThresholds) {
    if (combo >= threshold) multiplier += 1;
  }
  return Math.min(multiplier, comboConfig.maxMultiplier);
}
```

- [ ] **Step 4: Add `CONFIG.combo` to `src/config.js`**

In `src/config.js`, immediately after the closing `},` of the `rings: { ... }` block (currently ends at line 175, right before the blank line and `environment: {` block), insert:

```js
  combo: {
    // Points awarded per ring pass = basePoints * current multiplier. Score itself is
    // never reduced by a miss — only the streak/multiplier resets.
    basePoints: 1,
    // Streak length required to reach each multiplier tier: 2x at 2, 3x at 5, 4x at 9,
    // 5x at 14. Index i's threshold grants multiplier i+2.
    tierThresholds: [2, 5, 9, 14],
    maxMultiplier: 5,
    // Optional decay: break the combo if no ring is passed within `seconds`. Off by
    // default — this is a chill flyer, exploring shouldn't cost the player their streak.
    timeout: { enabled: false, seconds: 12 },
    // Where the combo HUD badge renders: 'score' anchors it near the score cluster
    // (default); 'reticle' centers it near the reticle for A/B comparison.
    hudPlacement: 'score',
  },

```

- [ ] **Step 5: Run test to verify it passes**

Run: `node _test-combo-math.mjs`
Expected: PASS — prints `comboMath: all assertions passed`.

- [ ] **Step 6: Commit**

```bash
git add src/comboMath.js src/config.js _test-combo-math.mjs
git commit -m "$(cat <<'EOF'
Add combo multiplier math and CONFIG.combo

Pure tier-threshold calculation kept free of THREE/DOM so it's shared
between live scoring (rings.js, next) and the best-combo display.
EOF
)"
```

---

### Task 2: `rings.js` — miss-detection fix + combo state, `breakCombo`, events

**Files:**
- Modify: `src/rings.js` (whole file — see current content below)
- Test: `_test-rings-combo.mjs` (repo root)

**Interfaces:**
- Consumes: `multiplierForCombo(combo, comboConfig)` from `src/comboMath.js` (Task 1); `CONFIG.combo` from `src/config.js` (Task 1).
- Produces (on `RingCourse` instances):
  - `combo: number`, `multiplier: number`, `bestComboRun: number` (peak streak this run)
  - `onScore: ((score: number, points: number) => void) | null` (signature changed — now passes `points` as 2nd arg)
  - `onMiss: (() => void) | null` (unchanged signature)
  - `onComboIncrement: ((payload: { combo: number, multiplier: number, points: number }) => void) | null`
  - `onComboBreak: ((payload: { reason: string, brokenCombo: number, brokenMultiplier: number }) => void) | null`
  - `onMultiplierTierUp: ((payload: { multiplier: number }) => void) | null`
  - `breakCombo(reason: string): void` — public; no-ops if `combo === 0`.

This is the core logic change. The current `rings.js` has this `update()` method (the only method changing behavior beyond additions):

```js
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
```

The bug: the `else if (Math.abs(along) > R.strayDistance)` branch (player strays/turns away without ever crossing the ring's plane) discards the ring via `_reseedAhead()` with **no** `onMiss()` call — a player could dodge a combo break by veering away instead of flying through off-center. Fix: call the same miss handling there too, for the abandoned front ring only (not the rest of the discarded buffer, which was never attempted).

- [ ] **Step 1: Write the failing test**

Create `_test-rings-combo.mjs`. This exercises `RingCourse` directly with plain Node — no browser needed, since neither `Ring`/`RingCourse` construction nor `terrainHeight()` touch the DOM (verified: `terrain.js`'s `terrainHeight` is pure noise math, and `terrainRockBlend.js` — only used by the unrelated `TerrainPatch` class, never by `terrainHeight` — has no `document`/`window`/`canvas` references at module scope).

```js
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
  course.onScore = (score, points) => scoreEvents.push({ score, points });

  // Directly exercise the pass path via the public update() using a plane positioned to
  // cross ring 0's plane dead-center, repeated for each ring in the pre-seeded buffer.
  const passes = CONFIG.rings.bufferCount; // course keeps re-seeding, pass this many times
  for (let i = 0; i < passes; i++) {
    const ring = course.rings[0];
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
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node _test-rings-combo.mjs`
Expected: FAIL — `course.combo` is `undefined` (property doesn't exist yet), assertion error on the first `assert.equal(course.combo, passes, ...)`.

- [ ] **Step 3: Implement the changes in `src/rings.js`**

Add the import at the top (after the existing `terrainHeight` import):

```js
import { multiplierForCombo } from './comboMath.js';
```

In the `RingCourse` constructor, after the existing `this.onScore = null;` / `this.onMiss = null;` lines, add:

```js
    this.onComboIncrement = null;
    this.onComboBreak = null;
    this.onMultiplierTierUp = null;
```

In `reset(startPosition, startHeading)`, after `this.passed = 0;`, add:

```js
    this.combo = 0;
    this.multiplier = 1;
    this.bestComboRun = 0;
    this._lastPassTime = this._clockNow();
```

In `restartRun()`, after `this.passed = 0;`, add the same four lines:

```js
    this.combo = 0;
    this.multiplier = 1;
    this.bestComboRun = 0;
    this._lastPassTime = this._clockNow();
```

Replace the entire `update(planePosition)` method with:

```js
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
        this._passRing();
      } else {
        this._missRing();
      }
      this._advance();
    } else if (Math.abs(along) > R.strayDistance) {
      // Player strayed/turned away without ever crossing this ring's plane -- it's
      // abandoned, not resolved. Counts as a miss (breaks the combo) same as flying
      // through off-center, otherwise a player could dodge a combo break just by veering
      // away instead of flying through. Only the front, in-progress ring counts as
      // "attempted" -- the rest of the discarded buffer never was.
      this._missRing();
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

    this.onScore?.(this.score, points);
    this.onComboIncrement?.({ combo: this.combo, multiplier: this.multiplier, points });
    if (tierRose) this.onMultiplierTierUp?.({ multiplier: this.multiplier });
  }

  _missRing() {
    this.onMiss?.();
    this.breakCombo('miss');
  }

  /** Public so future red/special rings can break the combo directly. No-ops at zero
   *  combo so an already-broken streak doesn't fire redundant break events/sounds. */
  breakCombo(reason) {
    if (this.combo === 0) return;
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
```

- [ ] **Step 4: Run test to verify it passes**

Run: `node _test-rings-combo.mjs`
Expected: PASS — prints all seven `passed` lines plus `rings-combo: all assertions passed`.

- [ ] **Step 5: Commit**

```bash
git add src/rings.js _test-rings-combo.mjs
git commit -m "$(cat <<'EOF'
Add combo/multiplier state to RingCourse, fix silent-abandon miss gap

RingCourse now tracks combo/multiplier/bestComboRun and exposes a public
breakCombo(reason) plus onComboIncrement/onComboBreak/onMultiplierTierUp
hooks, matching the existing onScore/onMiss callback pattern.

Also fixes a real gap: a ring abandoned by straying past strayDistance
without ever crossing its plane was silently discarded with no onMiss
call, which would have let a player dodge a combo break just by veering
away instead of flying through off-center. Both resolution paths now
report a miss consistently.
EOF
)"
```

---

### Task 3: `ui/bestCombo.js` — persistence

**Files:**
- Create: `src/ui/bestCombo.js`
- Test: `_test-best-combo.mjs` (repo root)

**Interfaces:**
- Consumes: nothing new (uses `localStorage`, same as `src/ui/bestScore.js`).
- Produces: `getBestCombo(): { streak: number, multiplier: number }`, `submitCombo(streak: number, multiplier: number): boolean` (returns whether it was a new best, mirrors `submitScore`'s contract in `src/ui/bestScore.js`).

- [ ] **Step 1: Write the failing test**

Create `_test-best-combo.mjs`. Node has no `localStorage` global, so this stubs a minimal in-memory one before importing the module under test:

```js
import assert from 'node:assert/strict';

class MemoryStorage {
  constructor() { this._data = new Map(); }
  getItem(key) { return this._data.has(key) ? this._data.get(key) : null; }
  setItem(key, value) { this._data.set(key, String(value)); }
}
globalThis.localStorage = new MemoryStorage();

const { getBestCombo, submitCombo } = await import('./src/ui/bestCombo.js');

assert.deepEqual(getBestCombo(), { streak: 0, multiplier: 1 }, 'no stored value -> zero default');

assert.equal(submitCombo(5, 3), true, 'first submission is always a new best');
assert.deepEqual(getBestCombo(), { streak: 5, multiplier: 3 });

assert.equal(submitCombo(3, 2), false, 'a lower streak is not a new best');
assert.deepEqual(getBestCombo(), { streak: 5, multiplier: 3 }, 'stored value unchanged');

assert.equal(submitCombo(9, 4), true, 'a higher streak is a new best');
assert.deepEqual(getBestCombo(), { streak: 9, multiplier: 4 });

assert.equal(submitCombo(9, 4), false, 'an equal streak is not a new best');

console.log('best-combo: all assertions passed');
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node _test-best-combo.mjs`
Expected: FAIL — `Cannot find module './src/ui/bestCombo.js'`.

- [ ] **Step 3: Write `src/ui/bestCombo.js`**

```js
const BEST_COMBO_KEY = 'nightfall.bestCombo';

export function getBestCombo() {
  const raw = localStorage.getItem(BEST_COMBO_KEY);
  if (!raw) return { streak: 0, multiplier: 1 };
  try {
    const parsed = JSON.parse(raw);
    return { streak: Number(parsed.streak) || 0, multiplier: Number(parsed.multiplier) || 1 };
  } catch {
    return { streak: 0, multiplier: 1 };
  }
}

/** Returns true if this streak is a new best (and persists it, along with the multiplier
 *  it reached). Mirrors submitScore()'s contract in bestScore.js. */
export function submitCombo(streak, multiplier) {
  const best = getBestCombo();
  if (streak <= best.streak) return false;
  localStorage.setItem(BEST_COMBO_KEY, JSON.stringify({ streak, multiplier }));
  return true;
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `node _test-best-combo.mjs`
Expected: PASS — prints `best-combo: all assertions passed`.

- [ ] **Step 5: Commit**

```bash
git add src/ui/bestCombo.js _test-best-combo.mjs
git commit -m "$(cat <<'EOF'
Add best-combo localStorage persistence

Mirrors bestScore.js's getBestScore/submitScore contract for the new
best-combo record (streak + multiplier reached).
EOF
)"
```

---

### Task 4: `sound.js` — tier-scaled chime pitch + combo-break sound

**Files:**
- Modify: `src/ui/sound.js:96-103` (the `playRingPass`/`playMiss` region)
- Test: `_test-combo-sound.cjs` (repo root, Playwright — WebAudio needs `window`, which doesn't exist under plain Node, so `sound.js` cannot be exercised outside a browser)

**Interfaces:**
- Consumes: nothing new.
- Produces: `SoundEngine.playRingPass(tier: number = 1): void` (signature changed — now takes a tier/multiplier number, 1 = base pitch, higher = higher pitch), `SoundEngine.playComboBreak(): void` (new).

- [ ] **Step 1: Write the failing test**

This repo has no unit-test runner; DOM/WebAudio behavior is verified the same way the existing `_test-fixes.cjs` does it — Playwright driving the Vite dev server and reading `window.__debug`. Start the dev server first in a separate terminal/background process: `npm run dev` (note the printed port, e.g. `http://localhost:5173/`).

Create `_test-combo-sound.cjs` (adjust the port in the URL if `npm run dev` printed a different one):

```js
const { chromium } = require('playwright');

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  const pageErrors = [];
  page.on('pageerror', (err) => pageErrors.push(err.message));

  await page.goto('http://localhost:5173/', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#intro-title', { state: 'visible' });
  // A real user gesture unlocks the AudioContext (see UI._setupAudioUnlock).
  await page.mouse.move(50, 50);
  await page.mouse.down();
  await page.mouse.up();
  await page.waitForTimeout(100);

  const result = await page.evaluate(() => {
    const sound = window.__debug.ui.sound;
    const freqs = [];
    // Capture the frequencies playRingPass schedules by intercepting
    // AudioContext.createOscillator for the duration of this call.
    const ctx = sound.ctx;
    const originalCreateOscillator = ctx.createOscillator.bind(ctx);
    ctx.createOscillator = () => {
      const osc = originalCreateOscillator();
      const originalSetValueAtTime = osc.frequency.setValueAtTime.bind(osc.frequency);
      osc.frequency.setValueAtTime = (value, time) => {
        freqs.push(value);
        return originalSetValueAtTime(value, time);
      };
      return osc;
    };

    for (const tier of [1, 2, 3, 4, 5]) {
      sound.playRingPass(tier);
    }
    sound.playComboBreak();

    ctx.createOscillator = originalCreateOscillator;
    return { freqCount: freqs.length, firstFiveTierOneFreqs: freqs.slice(0, 2) };
  });

  console.log('pageErrors:', pageErrors);
  console.log('result:', result);

  if (pageErrors.length > 0) throw new Error('Page errors occurred: ' + pageErrors.join(', '));
  // Each playRingPass schedules 2 oscillators; 5 calls + 1 playComboBreak (1 oscillator) = 11.
  if (result.freqCount !== 11) throw new Error(`Expected 11 scheduled frequencies, got ${result.freqCount}`);

  console.log('combo-sound: no page errors, all oscillators scheduled successfully');
  await browser.close();
})();
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node _test-combo-sound.cjs`
Expected: FAIL — `TypeError: sound.playComboBreak is not a function` (and `playRingPass` still takes no tier argument, so the pitch-scaling behavior doesn't exist yet).

- [ ] **Step 3: Implement the changes in `src/ui/sound.js`**

Replace the existing `playRingPass()` method:

```js
  playRingPass() {
    this._tone({ freq: 880, duration: 0.14, type: 'sine', gain: 0.12 });
    this._tone({ freq: 1320, duration: 0.18, type: 'sine', gain: 0.08, delay: 0.03 });
  }
```

with:

```js
  /** tier: current multiplier (1..CONFIG.combo.maxMultiplier). Pitch rises with the
   *  combo so a hot streak audibly feels hot. */
  playRingPass(tier = 1) {
    const pitchScale = 1 + (Math.max(1, tier) - 1) * 0.12;
    this._tone({ freq: 880 * pitchScale, duration: 0.14, type: 'sine', gain: 0.12 });
    this._tone({ freq: 1320 * pitchScale, duration: 0.18, type: 'sine', gain: 0.08, delay: 0.03 });
  }
```

Then, immediately after the existing `playMiss()` method, add:

```js
  /** Short, non-harsh downward tone for losing a combo streak -- distinct from playMiss
   *  (a missed ring), since a break can also come from a red ring later. */
  playComboBreak() {
    this._tone({ freq: 340, freqEnd: 160, duration: 0.22, type: 'triangle', gain: 0.08 });
  }
```

- [ ] **Step 4: Run test to verify it passes**

Run: `node _test-combo-sound.cjs`
Expected: PASS — prints `pageErrors: []`, the result object, and `combo-sound: no page errors, all oscillators scheduled successfully`.

- [ ] **Step 5: Commit**

```bash
git add src/ui/sound.js _test-combo-sound.cjs
git commit -m "$(cat <<'EOF'
Scale ring-pass chime pitch with combo tier, add combo-break sound

playRingPass now takes the current multiplier tier and raises pitch with
it. New playComboBreak() gives a short, non-harsh downward tone distinct
from playMiss (a missed ring) since combo breaks will later also come
from red rings.
EOF
)"
```

---

### Task 5: HUD markup + CSS — combo badge, tier escalation, break feedback, best-combo lines

**Files:**
- Modify: `index.html:48-60` (inside `#hud`), `index.html:96-99` (intro screen), `index.html:134-136` (crash screen)
- Modify: `src/style.css` (append new rules; extend the existing reduced-motion block)

**Interfaces:**
- Produces DOM elements consumed by Task 6 (`hud.js`) and Task 7 (`gameover.js`/`menu.js`):
  `#combo-badge` (with `data-placement`, `data-tier` attributes), `#combo-mult`, `#combo-streak`,
  `#best-combo` / `#best-combo-value` (intro screen), `#crash-best-combo` / `#crash-best-combo-value` (crash screen).
- CSS classes consumed by Task 6: `.visible`, `.pop`, `.break` on `#combo-badge`.

This task is markup/CSS only — verified visually plus a lightweight Playwright DOM-structure check, since the interactive behavior (classes toggling) is driven by `hud.js` in Task 6. Full interaction is verified end-to-end in Task 6's test.

- [ ] **Step 1: Write the failing test**

Create `_test-combo-markup.cjs` (assumes `npm run dev` is running, matching Task 4's port):

```js
const { chromium } = require('playwright');

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  await page.goto('http://localhost:5173/', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#intro-title', { state: 'visible' });

  const checks = await page.evaluate(() => {
    const get = (id) => document.getElementById(id);
    return {
      comboBadgeExists: !!get('combo-badge'),
      comboBadgePlacement: get('combo-badge')?.dataset.placement,
      comboBadgeTier: get('combo-badge')?.dataset.tier,
      comboMultText: get('combo-mult')?.textContent,
      comboStreakText: get('combo-streak')?.textContent,
      bestComboExists: !!get('best-combo'),
      bestComboHiddenByDefault: get('best-combo')?.hidden,
      crashBestComboExists: !!get('crash-best-combo'),
    };
  });

  console.log('checks:', checks);

  const expected = {
    comboBadgeExists: true,
    comboBadgePlacement: 'score',
    comboBadgeTier: '0',
    comboMultText: 'x1',
    comboStreakText: '0 combo',
    bestComboExists: true,
    bestComboHiddenByDefault: true,
    crashBestComboExists: true,
  };
  for (const [key, value] of Object.entries(expected)) {
    if (checks[key] !== value) throw new Error(`${key}: expected ${value}, got ${checks[key]}`);
  }

  console.log('combo-markup: all checks passed');
  await browser.close();
})();
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node _test-combo-markup.cjs`
Expected: FAIL — `comboBadgeExists: false` (elements don't exist yet).

- [ ] **Step 3: Add the HTML markup**

In `index.html`, inside `<div id="hud" class="hud" hidden>`, right after the closing `</div>` of `#hud-objectives` (currently followed by `<div id="danger-warning" ...>`), insert:

```html
        <div class="combo-badge" id="combo-badge" data-placement="score" data-tier="0" aria-hidden="true">
          <span class="combo-mult" id="combo-mult">x1</span>
          <span class="combo-streak" id="combo-streak">0 combo</span>
        </div>

```

so that region reads:

```html
        <div id="hud-objectives" class="hud-cluster instrument-panel">
          <div class="stat" id="stat-score">
            <span class="stat-value" id="hud-score">0</span>
            <span class="stat-label">Score</span>
          </div>
          <div class="stat" id="stat-time">
            <span class="stat-value" id="hud-time">0:00</span>
            <span class="stat-label">Time</span>
          </div>
        </div>

        <div class="combo-badge" id="combo-badge" data-placement="score" data-tier="0" aria-hidden="true">
          <span class="combo-mult" id="combo-mult">x1</span>
          <span class="combo-streak" id="combo-streak">0 combo</span>
        </div>

        <div id="danger-warning" class="danger-warning" hidden>Pull Up</div>
```

On the intro screen, right after `<p id="best-score" class="best-score" hidden>Best&nbsp;<span id="best-score-value">0</span></p>`, insert:

```html
          <p id="best-combo" class="best-combo-line" hidden>Best Combo&nbsp;<span id="best-combo-value">x1 · 0</span></p>
```

On the crash screen, right after `<p id="new-best" class="new-best" hidden>New Best</p>`, insert:

```html
          <p id="crash-best-combo" class="best-combo-line" hidden>Best Combo&nbsp;<span id="crash-best-combo-value">x1 · 0</span></p>
```

- [ ] **Step 4: Add the CSS**

In `src/style.css`, right after the `@keyframes ring-pop-rise { ... }` block (ends at line 429, right before `.danger-warning {`), insert:

```css
/* ---------- Combo badge ---------- */

.combo-badge {
  position: absolute;
  z-index: 3;
  display: flex;
  flex-direction: column;
  gap: 1px;
  pointer-events: none;
  opacity: 0;
  transition: opacity 200ms ease;
}

.combo-badge.visible {
  opacity: 1;
}

.combo-badge[data-placement='score'] {
  top: calc(max(20px, env(safe-area-inset-top)) + 78px);
  right: max(72px, calc(env(safe-area-inset-right) + 60px));
  align-items: flex-end;
}

.combo-badge[data-placement='reticle'] {
  left: 50%;
  top: calc(50% + 64px);
  transform: translateX(-50%);
  align-items: center;
}

.combo-mult {
  font-family: var(--font-mono);
  font-size: 20px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  line-height: 1;
  color: var(--accent);
  text-shadow: 0 0 12px var(--accent-glow);
}

.combo-streak {
  font-family: var(--font-mono);
  font-size: 10px;
  font-variant-numeric: tabular-nums;
  letter-spacing: 0.05em;
  color: var(--text-dim);
}

/* Tier escalation: data-tier is (multiplier - 1), 0..4 for 1x..5x. Warmer, stronger glow,
   and (from tier 2 up) a subtle brightness pulse whose speed increases with the tier, so a
   high combo visibly reads as "hot". */
.combo-badge[data-tier='1'] .combo-mult {
  color: #ffcf7a;
  text-shadow: 0 0 16px var(--accent-glow);
}

.combo-badge[data-tier='2'] .combo-mult {
  color: #ffb257;
  text-shadow: 0 0 20px var(--accent-glow), 0 0 8px var(--accent2-glow);
  animation: combo-pulse 1.4s ease-in-out infinite;
}

.combo-badge[data-tier='3'] .combo-mult {
  color: #ff9d4d;
  text-shadow: 0 0 26px var(--accent-glow), 0 0 10px var(--accent2-glow);
  animation: combo-pulse 1.1s ease-in-out infinite;
}

.combo-badge[data-tier='4'] .combo-mult {
  color: #ff8a3d;
  text-shadow: 0 0 32px var(--accent-glow), 0 0 14px var(--accent2-glow);
  animation: combo-pulse 0.85s ease-in-out infinite;
}

@keyframes combo-pulse {
  0%, 100% { filter: brightness(1); }
  50% { filter: brightness(1.4); }
}

.combo-badge.pop .combo-mult {
  animation: combo-pop var(--t-fast) var(--ease-out);
}

@keyframes combo-pop {
  0% { transform: scale(1); }
  45% { transform: scale(1.4); }
  100% { transform: scale(1); }
}

.combo-badge.break {
  animation: combo-break 480ms ease-out;
}

@keyframes combo-break {
  0% { transform: scale(1); filter: saturate(1) brightness(1); }
  25% { transform: scale(1.15) rotate(-2deg); filter: saturate(0.3) brightness(1.6); }
  60% { transform: scale(0.85) rotate(1deg); filter: saturate(0) brightness(0.8); opacity: 0.5; }
  100% { transform: scale(1) rotate(0deg); filter: saturate(1) brightness(1); opacity: 1; }
}

```

Then extend `.best-score` to share styling with the new best-combo lines. Change:

```css
.best-score {
  margin: 4px 0 0;
  font-family: var(--font-mono);
  font-size: 14px;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--text-dim);
  opacity: 0;
  animation: fade-up var(--t-med) var(--ease-out) 640ms forwards;
}

.best-score[hidden] {
  display: none;
}

#best-score-value {
  color: var(--accent);
  font-weight: 600;
}
```

to:

```css
.best-score,
.best-combo-line {
  margin: 4px 0 0;
  font-family: var(--font-mono);
  font-size: 14px;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--text-dim);
  opacity: 0;
  animation: fade-up var(--t-med) var(--ease-out) 640ms forwards;
}

.best-score[hidden],
.best-combo-line[hidden] {
  display: none;
}

#best-score-value,
#best-combo-value,
#crash-best-combo-value {
  color: var(--accent);
  font-weight: 600;
}
```

Finally, extend the existing `@media (prefers-reduced-motion: reduce)` block (around line 899). Change this group:

```css
  #stat-score.pop .stat-value,
  .reticle.locked,
  .new-best,
  #danger-vignette,
  .danger-warning {
    animation: none;
  }
```

to:

```css
  #stat-score.pop .stat-value,
  .reticle.locked,
  .new-best,
  #danger-vignette,
  .danger-warning,
  .combo-badge.pop .combo-mult,
  .combo-badge.break {
    animation: none;
  }
  .combo-mult {
    animation: none !important;
  }
```

- [ ] **Step 5: Run test to verify it passes**

Run: `node _test-combo-markup.cjs`
Expected: PASS — prints the checks object and `combo-markup: all checks passed`.

- [ ] **Step 6: Commit**

```bash
git add index.html src/style.css _test-combo-markup.cjs
git commit -m "$(cat <<'EOF'
Add combo badge markup and tier-escalating CSS

Badge defaults near the score cluster (CONFIG.combo.hudPlacement =
'score'), with a 'reticle' placement variant for A/B comparison. Tier
color/glow/pulse escalates via a data-tier attribute (0..4); pop and
break keyframes plus best-combo lines on the intro/crash screens.
Reduced-motion disables the pulse/pop/break animations, matching the
existing pattern for #stat-score.pop and .ring-pop.
EOF
)"
```

---

### Task 6: `hud.js` + `UI.js` — wire the badge to real events

**Files:**
- Modify: `src/ui/hud.js`
- Modify: `src/ui/UI.js`
- Test: `_test-combo-hud.cjs` (repo root, Playwright)

**Interfaces:**
- Consumes: DOM elements from Task 5 (`#combo-badge`, `#combo-mult`, `#combo-streak`); `CONFIG.combo.hudPlacement` from Task 1; `SoundEngine.playRingPass(tier)` / `playComboBreak()` from Task 4.
- Produces: `Hud.comboIncrement({ combo, multiplier, points }): void`, `Hud.comboBreak({ reason, brokenCombo, brokenMultiplier }): void`, `Hud.ringPass(points: number): void` (signature changed — now takes points), all also exposed on `UI` (`UI.comboIncrement`, `UI.comboBreak`, `UI.ringPass(points)`) for Task 7 to call.

- [ ] **Step 1: Write the failing test**

Create `_test-combo-hud.cjs` (assumes `npm run dev` is running):

```js
const { chromium } = require('playwright');

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  const pageErrors = [];
  page.on('pageerror', (err) => pageErrors.push(err.message));

  await page.goto('http://localhost:5173/', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#intro-title', { state: 'visible' });
  await page.mouse.move(50, 50);
  await page.mouse.down();
  await page.mouse.up();
  await page.click('#start-btn');
  await page.waitForSelector('#hud:not([hidden])', { state: 'attached' });

  const result = await page.evaluate(async () => {
    const hud = window.__debug.ui.hud;

    hud.comboIncrement({ combo: 1, multiplier: 1, points: 1 });
    await new Promise((r) => setTimeout(r, 20));
    const afterFirst = {
      visible: document.getElementById('combo-badge').classList.contains('visible'),
      tier: document.getElementById('combo-badge').dataset.tier,
      mult: document.getElementById('combo-mult').textContent,
      streak: document.getElementById('combo-streak').textContent,
    };

    hud.comboIncrement({ combo: 2, multiplier: 2, points: 2 });
    await new Promise((r) => setTimeout(r, 20));
    const afterTierUp = {
      tier: document.getElementById('combo-badge').dataset.tier,
      mult: document.getElementById('combo-mult').textContent,
      streak: document.getElementById('combo-streak').textContent,
      popped: document.getElementById('combo-badge').classList.contains('pop'),
    };

    hud.comboBreak({ reason: 'miss', brokenCombo: 2, brokenMultiplier: 2 });
    await new Promise((r) => setTimeout(r, 20));
    const afterBreak = {
      tier: document.getElementById('combo-badge').dataset.tier,
      mult: document.getElementById('combo-mult').textContent,
      streak: document.getElementById('combo-streak').textContent,
      broke: document.getElementById('combo-badge').classList.contains('break'),
      stillVisible: document.getElementById('combo-badge').classList.contains('visible'),
    };

    // ringPass(points) should show the actual points, not a hardcoded "+1".
    hud.ringPass(3);
    await new Promise((r) => setTimeout(r, 20));
    const popText = document.querySelector('.ring-pop')?.textContent;

    return { afterFirst, afterTierUp, afterBreak, popText };
  });

  console.log('pageErrors:', pageErrors);
  console.log('result:', JSON.stringify(result, null, 2));

  if (pageErrors.length > 0) throw new Error('Page errors occurred: ' + pageErrors.join(', '));

  const r = result;
  const assertions = [
    [r.afterFirst.visible === true, 'badge visible after first comboIncrement'],
    [r.afterFirst.tier === '0', 'tier 0 at multiplier 1'],
    [r.afterFirst.mult === 'x1', 'mult text x1'],
    [r.afterFirst.streak === '1 combo', 'streak text "1 combo"'],
    [r.afterTierUp.tier === '1', 'tier 1 at multiplier 2'],
    [r.afterTierUp.mult === 'x2', 'mult text x2'],
    [r.afterTierUp.streak === '2 combo', 'streak text "2 combo"'],
    [r.afterTierUp.popped === true, 'pop class applied on increment'],
    [r.afterBreak.tier === '0', 'tier resets to 0 on break'],
    [r.afterBreak.mult === 'x1', 'mult resets to x1 on break'],
    [r.afterBreak.streak === '0 combo', 'streak resets to "0 combo" on break'],
    [r.afterBreak.broke === true, 'break class applied'],
    [r.afterBreak.stillVisible === true, 'badge stays visible (at x1) after a break'],
    [r.popText === '+3', 'ring-pop floaty text shows actual points, not a hardcoded +1'],
  ];
  const failed = assertions.filter(([ok]) => !ok);
  if (failed.length > 0) {
    throw new Error('Failed: ' + failed.map(([, msg]) => msg).join('; '));
  }

  console.log('combo-hud: all assertions passed');
  await browser.close();
})();
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node _test-combo-hud.cjs`
Expected: FAIL — `hud.comboIncrement is not a function`.

- [ ] **Step 3: Implement the changes in `src/ui/hud.js`**

Add the import at the top of the file:

```js
import { CONFIG } from '../config.js';
```

In the constructor, after the existing `this.timeEl = document.getElementById('hud-time');` line, add:

```js
    this.comboBadge = document.getElementById('combo-badge');
    this.comboMultEl = document.getElementById('combo-mult');
    this.comboStreakEl = document.getElementById('combo-streak');
    this.comboBadge.dataset.placement = CONFIG.combo.hudPlacement === 'reticle' ? 'reticle' : 'score';
```

In `reset()`, after the existing `this.reticle.classList.remove('locked');` line, add:

```js
    this.comboBadge.classList.remove('visible', 'pop', 'break');
    this.comboBadge.dataset.tier = '0';
    this.comboMultEl.textContent = 'x1';
    this.comboStreakEl.textContent = '0 combo';
```

Replace the existing `ringPass()` method:

```js
  ringPass() {
    this.scoreStatEl.classList.remove('pop');
    // Force reflow so the animation restarts even on rapid consecutive passes.
    void this.scoreStatEl.offsetWidth;
    this.scoreStatEl.classList.add('pop');

    const pos = this._lastRingScreen ?? { x: window.innerWidth / 2, y: window.innerHeight / 2 };
    const pop = document.createElement('div');
    pop.className = 'ring-pop';
    pop.textContent = '+1';
    pop.style.left = `${pos.x}px`;
    pop.style.top = `${pos.y}px`;
    pop.addEventListener('animationend', () => pop.remove());
    document.getElementById('app').appendChild(pop);

    this.sound?.playRingPass();
  }
```

with:

```js
  ringPass(points) {
    this.scoreStatEl.classList.remove('pop');
    // Force reflow so the animation restarts even on rapid consecutive passes.
    void this.scoreStatEl.offsetWidth;
    this.scoreStatEl.classList.add('pop');

    const pos = this._lastRingScreen ?? { x: window.innerWidth / 2, y: window.innerHeight / 2 };
    const pop = document.createElement('div');
    pop.className = 'ring-pop';
    pop.textContent = `+${points}`;
    pop.style.left = `${pos.x}px`;
    pop.style.top = `${pos.y}px`;
    pop.addEventListener('animationend', () => pop.remove());
    document.getElementById('app').appendChild(pop);
  }

  comboIncrement({ combo, multiplier, points: _points }) {
    this.comboBadge.classList.add('visible');
    this.comboBadge.dataset.tier = String(multiplier - 1);
    this.comboMultEl.textContent = `x${multiplier}`;
    this.comboStreakEl.textContent = `${combo} combo`;

    this.comboBadge.classList.remove('pop');
    void this.comboBadge.offsetWidth;
    this.comboBadge.classList.add('pop');

    this.sound?.playRingPass(multiplier);
  }

  comboBreak() {
    this.comboBadge.classList.remove('break');
    void this.comboBadge.offsetWidth;
    this.comboBadge.classList.add('break');
    this.comboBadge.dataset.tier = '0';
    this.comboMultEl.textContent = 'x1';
    this.comboStreakEl.textContent = '0 combo';

    this.sound?.playComboBreak();
  }
```

Note: `ringPass()` no longer calls `this.sound?.playRingPass()` — that call moved into `comboIncrement()`, which fires on every ring pass alongside `ringPass()` (both are triggered from the same pass event in Task 7), so the sound still plays exactly once per pass, now pitched by tier instead of flat.

- [ ] **Step 4: Update `src/ui/UI.js`**

Replace the existing `ringPass()` method:

```js
  ringPass() {
    this.hud.ringPass();
  }
```

with:

```js
  ringPass(points) {
    this.hud.ringPass(points);
  }

  comboIncrement(payload) {
    this.hud.comboIncrement(payload);
  }

  comboBreak(payload) {
    this.hud.comboBreak(payload);
  }
```

- [ ] **Step 5: Run test to verify it passes**

Run: `node _test-combo-hud.cjs`
Expected: PASS — prints the result object and `combo-hud: all assertions passed`.

- [ ] **Step 6: Commit**

```bash
git add src/ui/hud.js src/ui/UI.js _test-combo-hud.cjs
git commit -m "$(cat <<'EOF'
Wire combo badge to HUD/UI: pop, tier escalation, break feedback

Hud.comboIncrement()/comboBreak() drive the badge's visible state,
data-tier, text, and pop/break animations, and trigger the tier-scaled
chime / break sound. ringPass() now shows the actual points earned
instead of a hardcoded "+1", and no longer plays the ring-pass sound
itself (moved to comboIncrement, which always fires alongside a pass).
EOF
)"
```

---

### Task 7: `FlightScene.js` + `main.js` — wire `RingCourse` to `UI`, plus best-combo submission

**Files:**
- Modify: `src/FlightScene.js:32-38` (callbacks object), `src/FlightScene.js:106-111` (RingCourse callback wiring), `src/FlightScene.js:266-273` (onCrash payload)
- Modify: `src/main.js:7-13` (FlightScene config)
- Modify: `src/ui/gameover.js`
- Modify: `src/ui/menu.js`
- Test: `_test-combo-integration.cjs` (repo root, Playwright)

**Interfaces:**
- Consumes: `RingCourse.onComboIncrement`/`onComboBreak`/`onMultiplierTierUp`/`onScore` (Task 2); `UI.ringPass(points)`/`comboIncrement(payload)`/`comboBreak(payload)` (Task 6); `multiplierForCombo` (Task 1); `getBestCombo`/`submitCombo` (Task 3).
- Produces: end-to-end wiring — no new public interface beyond what's already defined.

- [ ] **Step 1: Write the failing test**

Create `_test-combo-integration.cjs` (assumes `npm run dev` is running):

```js
const { chromium } = require('playwright');

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  const pageErrors = [];
  page.on('pageerror', (err) => pageErrors.push(err.message));

  await page.goto('http://localhost:5173/', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#intro-title', { state: 'visible' });
  await page.mouse.move(50, 50);
  await page.mouse.down();
  await page.mouse.up();
  await page.click('#start-btn');
  await page.waitForSelector('#hud:not([hidden])', { state: 'attached' });

  const result = await page.evaluate(async () => {
    const scene = window.__debug.scene;
    const ringCourse = scene.ringCourse;

    // Directly invoke the real callback FlightScene wired up (set in FlightScene's
    // constructor) -- this exercises the actual forwarding code path (state-gated
    // dispatch to UI), not a re-implementation of it.
    ringCourse.onComboIncrement({ combo: 3, multiplier: 2, points: 2 });
    await new Promise((r) => setTimeout(r, 20));
    const afterIncrement = {
      tier: document.getElementById('combo-badge').dataset.tier,
      mult: document.getElementById('combo-mult').textContent,
    };

    // Exercise breakCombo() through the real public API: set real state, then call it.
    ringCourse.combo = 3;
    ringCourse.multiplier = 2;
    ringCourse.breakCombo('test');
    await new Promise((r) => setTimeout(r, 20));
    const afterBreak = {
      mult: document.getElementById('combo-mult').textContent,
      comboState: ringCourse.combo,
    };

    // onCrash payload should carry bestCombo, and GameOver.show should persist +
    // display it.
    localStorage.removeItem('nightfall.bestCombo');
    ringCourse.bestComboRun = 6;
    window.__debug.ui.showCrash({ score: 42, time: 12, rings: 6, bestCombo: 6 });
    await new Promise((r) => setTimeout(r, 20));
    const crashScreen = {
      bestComboHidden: document.getElementById('crash-best-combo').hidden,
      bestComboText: document.getElementById('crash-best-combo-value').textContent,
      stored: localStorage.getItem('nightfall.bestCombo'),
    };

    return { afterIncrement, afterBreak, crashScreen };
  });

  console.log('pageErrors:', pageErrors);
  console.log('result:', JSON.stringify(result, null, 2));

  if (pageErrors.length > 0) throw new Error('Page errors occurred: ' + pageErrors.join(', '));

  const r = result;
  const assertions = [
    [r.afterIncrement.tier === '1', 'FlightScene forwards onComboIncrement to the HUD (tier 1 = 2x)'],
    [r.afterIncrement.mult === 'x2', 'badge shows x2 after the forwarded increment'],
    [r.afterBreak.mult === 'x1', 'badge resets to x1 after a real breakCombo() call'],
    [r.afterBreak.comboState === 0, 'RingCourse.combo is actually reset by breakCombo()'],
    [r.crashScreen.bestComboHidden === false, 'crash screen shows the best-combo line'],
    [r.crashScreen.bestComboText.includes('6'), 'crash screen shows the right streak'],
    [r.crashScreen.stored !== null, 'best combo was persisted to localStorage'],
  ];
  const failed = assertions.filter(([ok]) => !ok);
  if (failed.length > 0) {
    throw new Error('Failed: ' + failed.map(([, msg]) => msg).join('; '));
  }

  console.log('combo-integration: all assertions passed');
  await browser.close();
})();
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node _test-combo-integration.cjs`
Expected: FAIL — `ringCourse.onComboIncrement is not a function` (it's `null` until `FlightScene` wires it in this task; before this task it exists on `RingCourse` from Task 2 but is never assigned a forwarding function).

Actually: `RingCourse.onComboIncrement` is `null` (assignable, but unset), so calling it as `ringCourse.onComboIncrement({...})` throws `TypeError: ringCourse.onComboIncrement is not a function`. That confirms the wiring in `FlightScene` doesn't exist yet.

- [ ] **Step 3: Implement the changes in `src/FlightScene.js`**

In the constructor's `this.callbacks = { ... }` block, after the existing `onMiss: config.onMiss ?? (() => {}),` line, add:

```js
      onComboIncrement: config.onComboIncrement ?? (() => {}),
      onComboBreak: config.onComboBreak ?? (() => {}),
      onMultiplierTierUp: config.onMultiplierTierUp ?? (() => {}),
```

Replace the existing `RingCourse` callback wiring block:

```js
    this.ringCourse.onScore = (score) => {
      if (this.state === 'playing') this.callbacks.onRingPass(score);
    };
    this.ringCourse.onMiss = () => {
      if (this.state === 'playing') this.callbacks.onMiss();
    };
```

with:

```js
    this.ringCourse.onScore = (score, points) => {
      if (this.state === 'playing') this.callbacks.onRingPass(score, points);
    };
    this.ringCourse.onMiss = () => {
      if (this.state === 'playing') this.callbacks.onMiss();
    };
    this.ringCourse.onComboIncrement = (payload) => {
      if (this.state === 'playing') this.callbacks.onComboIncrement(payload);
    };
    this.ringCourse.onComboBreak = (payload) => {
      if (this.state === 'playing') this.callbacks.onComboBreak(payload);
    };
    this.ringCourse.onMultiplierTierUp = (payload) => {
      if (this.state === 'playing') this.callbacks.onMultiplierTierUp(payload);
    };
```

In `_update(dt)`, in the `crashed` branch, add `bestCombo` to the `onCrash` payload:

```js
      if (crashed) {
        this.state = 'crashed';
        this.callbacks.onCrash({
          score: this.ringCourse.score,
          rings: this.ringCourse.passed,
          time: this.flightTime,
        });
      }
```

becomes:

```js
      if (crashed) {
        this.state = 'crashed';
        this.callbacks.onCrash({
          score: this.ringCourse.score,
          rings: this.ringCourse.passed,
          time: this.flightTime,
          bestCombo: this.ringCourse.bestComboRun,
        });
      }
```

- [ ] **Step 4: Implement the changes in `src/main.js`**

Replace the `FlightScene` construction:

```js
const scene = new FlightScene(container, {
  onStats: (stats) => ui.updateStats(stats),
  onRingPass: () => ui.ringPass(),
  onMiss: () => ui.miss(),
  onAltitudeDanger: (severity) => ui.altitudeDanger(severity),
  onCrash: (result) => ui.showCrash(result),
});
```

with:

```js
const scene = new FlightScene(container, {
  onStats: (stats) => ui.updateStats(stats),
  onRingPass: (score, points) => ui.ringPass(points),
  onMiss: () => ui.miss(),
  onComboIncrement: (payload) => ui.comboIncrement(payload),
  onComboBreak: (payload) => ui.comboBreak(payload),
  onAltitudeDanger: (severity) => ui.altitudeDanger(severity),
  onCrash: (result) => ui.showCrash(result),
});
```

(`onMultiplierTierUp` is intentionally left unwired for now — `FlightScene` already defaults it to a no-op, and nothing needs to consume it yet; the hook exists for future features per the design spec.)

- [ ] **Step 5: Implement the changes in `src/ui/gameover.js`**

Add imports at the top, after the existing `import { submitScore } from './bestScore.js';`:

```js
import { getBestCombo, submitCombo } from './bestCombo.js';
import { multiplierForCombo } from '../comboMath.js';
import { CONFIG } from '../config.js';
```

In the constructor, after the existing `this.newBestEl = document.getElementById('new-best');` line, add:

```js
    this.bestComboEl = document.getElementById('crash-best-combo');
    this.bestComboValueEl = document.getElementById('crash-best-combo-value');
```

Replace the `show({ score, time })` method signature and body's opening lines:

```js
  show({ score, time }) {
    this.scoreEl.textContent = String(score);
    this.timeEl.textContent = formatTime(time);

    const isNewBest = submitScore(score);
    this.newBestEl.hidden = !isNewBest;

    this.crash.hidden = false;
```

with:

```js
  show({ score, time, bestCombo = 0 }) {
    this.scoreEl.textContent = String(score);
    this.timeEl.textContent = formatTime(time);

    const isNewBest = submitScore(score);
    this.newBestEl.hidden = !isNewBest;

    submitCombo(bestCombo, multiplierForCombo(bestCombo, CONFIG.combo));
    const persistedBestCombo = getBestCombo();
    if (persistedBestCombo.streak > 0) {
      this.bestComboValueEl.textContent = `x${persistedBestCombo.multiplier} · ${persistedBestCombo.streak}`;
      this.bestComboEl.hidden = false;
    } else {
      this.bestComboEl.hidden = true;
    }

    this.crash.hidden = false;
```

(the rest of the method — `this.crash.classList.remove('leaving'); this.sound?.playCrash(); ...` — is unchanged.)

- [ ] **Step 6: Implement the changes in `src/ui/menu.js`**

Add the import at the top, after `import { getBestScore } from './bestScore.js';`:

```js
import { getBestCombo } from './bestCombo.js';
```

In the constructor, after `this.bestScoreValueEl = document.getElementById('best-score-value');`, add:

```js
    this.bestComboEl = document.getElementById('best-combo');
    this.bestComboValueEl = document.getElementById('best-combo-value');
```

In `show()`, after the existing best-score `if`/`else` block (before `this.intro.hidden = false;`), add:

```js
    const bestCombo = getBestCombo();
    if (bestCombo.streak > 0) {
      this.bestComboValueEl.textContent = `x${bestCombo.multiplier} · ${bestCombo.streak}`;
      this.bestComboEl.hidden = false;
    } else {
      this.bestComboEl.hidden = true;
    }

```

- [ ] **Step 7: Run test to verify it passes**

Run: `node _test-combo-integration.cjs`
Expected: PASS — prints the result object and `combo-integration: all assertions passed`.

- [ ] **Step 8: Commit**

```bash
git add src/FlightScene.js src/main.js src/ui/gameover.js src/ui/menu.js _test-combo-integration.cjs
git commit -m "$(cat <<'EOF'
Wire RingCourse combo events through FlightScene/UI end to end

FlightScene forwards onComboIncrement/onComboBreak/onMultiplierTierUp
the same way it already forwards onScore/onMiss, gated to state ===
'playing'. onCrash's payload now carries bestCombo (this run's peak
streak); GameOver.show() persists it via submitCombo and renders the
all-time best on the crash screen; Menu.show() renders it on the intro
screen the same way it already does for best score.
EOF
)"
```

---

### Task 8: Full manual playthrough verification

**Files:** none (verification only)

**Interfaces:** none — this task confirms the whole feature works together in a real play session, since the individual tasks above verify wiring correctness but not real gameplay feel (visual pop timing, actual audible pitch rise, badge placement legibility).

- [ ] **Step 1: Start the dev server**

Run: `npm run dev` (note the printed local URL).

- [ ] **Step 2: Manual browser playthrough**

Open the printed URL in a browser and play through:
1. Take off, fly through several consecutive rings. Confirm: the combo badge appears near the score cluster, pops on each pass, the multiplier climbs (x1 → x2 at streak 2 → x3 at streak 5 → x4 at streak 9 → x5 at streak 14, capped), the glow/color warms and a pulse appears from x3 up, and the chime's pitch audibly rises with each pass.
2. Deliberately miss a ring (fly through off-center, wide of the ring) with an active combo. Confirm: the badge does a quick shatter/flash/desaturate, a downward tone plays, and it resets to "x1 · 0 combo" — not punishing, not harsh.
3. Deliberately abandon a ring (bank hard away from it until it's replaced) with an active combo. Confirm this **also** breaks the combo (this is the fix from Task 2) — this is the case most likely to have been missed before this feature existed.
4. Crash with a combo streak recorded during the run. Confirm the crash screen shows "Best Combo x{n} · {streak}" (first run: this run's peak becomes the new best). Return to the menu and confirm the same "Best Combo" line appears there.
5. Play a second, shorter run with a lower peak combo; confirm the crash/menu screens still show the previous (higher) best, not the new lower one.
6. Toggle the mute button and repeat a ring pass + a break; confirm no sound plays either way, with no console errors.
7. In OS/browser settings, enable "reduce motion", reload, and repeat a ring pass + a break; confirm the pop/pulse/shatter animations are suppressed (the badge still updates its text/color instantly, just without the animated motion).
8. In `src/config.js`, temporarily set `CONFIG.combo.hudPlacement` to `'reticle'`, reload, and confirm the badge now renders centered below the reticle instead of near the score cluster. Set it back to `'score'` afterward (or leave as a deliberate choice — see Step 3 below).

- [ ] **Step 3: Decide the default `hudPlacement` and finalize**

Ask whether `'score'` (as shipped) or `'reticle'` felt better as the default in step 8 above, and update `CONFIG.combo.hudPlacement` in `src/config.js` accordingly if the user prefers `'reticle'`. If changed, commit that as its own small commit:

```bash
git add src/config.js
git commit -m "Default combo badge placement to reticle after playtesting"
```

- [ ] **Step 4: Clean up verification scripts**

The root-level `_test-*.mjs`/`_test-*.cjs` scripts created in Tasks 1–7 follow this repo's existing convention (see `_test-fixes.cjs`, which is committed) of keeping ad hoc verification scripts in the repo rather than deleting them — they're cheap regression checks for this feature (pure-logic ones run instantly with plain `node`; the Playwright ones need `npm run dev` running). Leave them committed as-is; no action needed unless the user prefers them removed.
