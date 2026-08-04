# Red Hazard Rings Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Mix red hazard rings into the existing amber ring course; flying through one breaks the combo (no score loss, no crash), avoiding one is neutral, and both cases are backed by clearly distinct visuals/audio/HUD cues.

**Architecture:** Extend the existing `Ring`/`RingCourse` classes in `rings.js` with a per-ring `kind` (`'amber' | 'red'`) decided at spawn time, branching the existing crossing-plane pass/miss detection on `kind` instead of adding new geometry or timing logic. A new `onRedRingHit` event threads through `FlightScene` → `UI` → `Hud` the same way `onComboBreak`/`onMiss` already do, driving a dedicated sound and a one-shot screen flash. The HUD reticle/off-screen indicator get a `hazard` flag on the already-projected "next ring" payload.

**Tech Stack:** Vanilla JS + three.js (existing stack, no new dependencies). Tests: plain Node scripts (`.mjs`) for pure-logic unit tests, Playwright (`.cjs`) for browser/integration smoke tests — both patterns already used in this repo.

## Global Constraints

- No changes to flight physics, terrain, or collision (spec: "Do not change flight physics, terrain, or collision").
- No score penalty for hitting a red ring; only the combo/streak is lost, via the existing `breakCombo()` hook (spec: "call the existing breakCombo('redRing')... Do NOT subtract score and do NOT crash the player").
- Avoiding/missing a red ring must never break the combo (spec: "missing/avoiding one must NOT break the combo").
- Pass detection must reuse the same crossing-plane logic as amber rings and fire exactly once per ring (spec: "reuses the same reliable pass logic... triggers exactly once, no double-fire").
- Red vs. amber must be distinguishable by more than hue alone (spec: "Don't rely on hue alone").
- `CONFIG.redRings.spawnChance` must be exposed and tunable (spec default: ~15-20%, this plan uses 0.18).
- The red-ring hit-test radius is always `CONFIG.rings.radius` — identical to amber, independent of any red-specific tube-thickness scaling (2026-08-03 spec addendum).
- The attract-mode autopilot (`state === 'intro'`) must not target red rings (2026-08-03 spec addendum).
- No git commands are to be run by the implementer — the user handles all version control themselves. Do not `git add`/`git commit`/etc. at any step; skip those steps if this plan is executed by a skill that normally includes them.

---

### Task 1: `CONFIG.redRings` config block

**Files:**
- Modify: `src/config.js:163-175` (the existing `rings:` block)

**Interfaces:**
- Produces: `CONFIG.redRings = { spawnChance, color, emissiveIntensity, tubeScale, pulseSpeed, pulseAmount }`, consumed by Task 2.

- [ ] **Step 1: Add the config block**

In `src/config.js`, immediately after the closing `},` of the existing `rings: { ... }` block (currently ending at line 175, right before the `combo: {` block starts), insert:

```js
  redRings: {
    spawnChance: 0.18, // fraction of newly spawned rings that are red hazards
    color: 0xff3b3b,
    emissiveIntensity: 1.6, // slightly hotter base than amber's 1.4 so the pulse reads clearly
    tubeScale: 1.15, // red ring's tubeRadius = rings.tubeRadius * this -- a shape cue, not just color
    pulseSpeed: 4.5, // rad/s of the emissive hazard-light pulse
    pulseAmount: 0.6, // +/- swing around emissiveIntensity
  },
```

- [ ] **Step 2: Sanity-check the file still parses**

Run: `node -e "import('./src/config.js').then(m => console.log(m.CONFIG.redRings))"`
Expected: prints the object with `spawnChance: 0.18`, etc. No errors.

---

### Task 2: Ring `kind`, red mesh styling, hazard pulse, and pass/avoid detection

**Files:**
- Modify: `src/rings.js` (whole file — `buildRingMesh`, `Ring`, `RingCourse._spawnNext`, `RingCourse.update`, plus a new `RingCourse._hitRedRing`)
- Test: `_test-red-rings.mjs` (new file, same in-process pattern as `_test-rings-combo.mjs`)

**Interfaces:**
- Consumes: `CONFIG.redRings` (Task 1).
- Produces: `Ring.kind` (`'amber' | 'red'`), `Ring.update(now)`, `RingCourse.onRedRingHit` callback firing `{ position: THREE.Vector3 }`, consumed by Task 4 (`FlightScene`).

- [ ] **Step 1: Write the failing tests for kind assignment, hit, avoid, stray-avoid, and hit-radius invariance**

Create `_test-red-rings.mjs`:

```js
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

// --- Spawn distribution roughly matches CONFIG.redRings.spawnChance ---
{
  const course = makeCourse();
  const samples = 2000;
  let redCount = 0;
  for (let i = 0; i < samples; i++) {
    course._spawnNext();
    if (course.rings[course.rings.length - 1].kind === 'red') redCount++;
  }
  const observed = redCount / samples;
  const expected = CONFIG.redRings.spawnChance;
  assert.ok(
    Math.abs(observed - expected) < 0.04,
    `observed red fraction ${observed} should be within 0.04 of configured ${expected}`
  );

  console.log(`red-rings: spawn distribution ~${observed.toFixed(3)} vs configured ${expected} -- passed`);
}

console.log('red-rings: all assertions passed');
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `node _test-red-rings.mjs`
Expected: FAIL — `ring.kind` is `undefined` (no `kind` field yet), `onRedRingHit` never fires, `_hitRedRing` doesn't exist.

- [ ] **Step 3: Implement `kind`, red mesh styling, and the hazard pulse in `src/rings.js`**

Replace `buildRingMesh` and the `Ring` class with:

```js
const AMBER_EMISSIVE_INTENSITY = 1.4;

function buildRingMesh(kind) {
  const group = new THREE.Group();
  const isRed = kind === 'red';
  const RR = CONFIG.redRings;
  const color = isRed ? RR.color : CONFIG.colors.accent;
  const tubeRadius = isRed ? R.tubeRadius * RR.tubeScale : R.tubeRadius;

  // Bloom (see postfx.js) now provides the glow around the emissive core, so there's
  // no need for a separate fake additive halo mesh.
  const coreGeo = new THREE.TorusGeometry(R.radius, tubeRadius, R.radialSegments, R.tubularSegments);
  const coreMat = new THREE.MeshStandardMaterial({
    color,
    emissive: color,
    emissiveIntensity: isRed ? RR.emissiveIntensity : AMBER_EMISSIVE_INTENSITY,
    metalness: 0.2,
    roughness: 0.3,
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

  /** Animates the hazard-light emissive pulse for red rings; no-op for amber -- this is
   *  purely cosmetic and never touches R.radius, so it can't affect hit detection. */
  update(now) {
    if (this.kind !== 'red') return;
    const RR = CONFIG.redRings;
    const pulse = RR.emissiveIntensity + Math.sin(now * 0.001 * RR.pulseSpeed) * RR.pulseAmount;
    this._materials[0].emissiveIntensity = Math.max(pulse, 0.2);
  }

  dispose(scene) {
    scene.remove(this.group);
    for (const g of this._geometries) g.dispose();
    for (const m of this._materials) m.dispose();
  }
}
```

- [ ] **Step 4: Implement kind selection at spawn time**

In `RingCourse._spawnNext()`, change:

```js
    const ring = new Ring(this.scene, center, dir);
    this.rings.push(ring);
```

to:

```js
    const kind = Math.random() < CONFIG.redRings.spawnChance ? 'red' : 'amber';
    const ring = new Ring(this.scene, center, dir, kind);
    this.rings.push(ring);
```

- [ ] **Step 5: Add `onRedRingHit` and branch pass/avoid detection on `kind`**

In `RingCourse.constructor`, add alongside the other `on*` callback fields:

```js
    this.onRedRingHit = null;
```

Replace the body of `update(planePosition)` from the crossing check onward — i.e. everything from `if (prevAlong < 0 && along >= 0) {` through the `_updateComboTimeout();` call — with:

```js
    if (!ring._prevAlong && ring._prevAlong !== 0) ring._prevAlong = along;
    const prevAlong = ring._prevAlong ?? along;

    if (prevAlong < 0 && along >= 0) {
      const lateral = toPlane.clone().addScaledVector(ring.axis, -along).length();
      const throughCenter = lateral < R.radius;
      if (ring.kind === 'red') {
        if (throughCenter) this._hitRedRing(ring);
        // else: avoided -- red rings are obstacles to dodge, not gates to miss.
      } else if (throughCenter) {
        this._passRing();
      } else {
        this._missRing();
      }
      this._advance();
    } else if (Math.abs(along) > R.strayDistance) {
      // Player strayed/turned away without ever crossing this ring's plane. For amber
      // this is an abandoned attempt (counts as a miss, same as flying through
      // off-center). For red it's just successfully avoiding a hazard -- no penalty.
      if (ring.kind !== 'red') this._missRing();
      this._reseedAhead(planePosition);
    } else {
      ring._prevAlong = along;
    }

    this._updateComboTimeout();
```

Also, at the top of `update(planePosition)`, right after the `if (this.rings.length === 0) return;` guard, add the per-frame pulse tick:

```js
    for (const r of this.rings) r.update(this._clockNow());
```

Finally, add the new method near `_missRing`/`breakCombo`:

```js
  /** Flying through a red hazard ring: no score change, just breaks the streak (the same
   *  public breakCombo() amber misses use) plus a distinct event so other features (sound,
   *  screen flash, and future ones) can react to a hit specifically. */
  _hitRedRing(ring) {
    this.onRedRingHit?.({ position: ring.center.clone() });
    this.breakCombo('redRing');
  }
```

- [ ] **Step 6: Run the new test and the existing ring/combo test to confirm both pass**

Run: `node _test-red-rings.mjs`
Expected: `red-rings: all assertions passed`

Run: `node _test-rings-combo.mjs`
Expected: `rings-combo: all assertions passed` (confirms amber behavior is untouched)

---

### Task 3: `FlightScene` wiring — `onRedRingHit`, hazard flag on the reticle projection, attract-mode autopilot avoids red

**Files:**
- Modify: `src/FlightScene.js:32-41` (callbacks object), `src/FlightScene.js` (`_buildScene`'s ring-course callback wiring, `_projectNextRing`, `_autopilotControl`)
- Test: `_test-red-ring-flightscene.cjs` (new file, Playwright, following the `_test-combo-integration.cjs` pattern)

**Interfaces:**
- Consumes: `RingCourse.onRedRingHit` (Task 2), `Ring.kind` (Task 2).
- Produces: `FlightScene` config option `onRedRingHit(payload)`; `_projectNextRing()` return value gains `hazard: boolean`, consumed by Task 6 (`Hud`).

- [ ] **Step 1: Add the callback default**

In `src/FlightScene.js`, in the `this.callbacks = { ... }` object (around line 32), add:

```js
      onRedRingHit: config.onRedRingHit ?? (() => {}),
```

- [ ] **Step 2: Wire the ring-course event through, gated the same way as the others**

Immediately after the existing block:

```js
    this.ringCourse.onMultiplierTierUp = (payload) => {
      if (this.state === 'playing') this.callbacks.onMultiplierTierUp(payload);
    };
```

add:

```js
    this.ringCourse.onRedRingHit = (payload) => {
      if (this.state === 'playing') this.callbacks.onRedRingHit(payload);
    };
```

- [ ] **Step 3: Add the `hazard` flag to the projected ring payload**

In `_projectNextRing()`, change the return statement from:

```js
    return {
      ndcX: this._projectedVec.x,
      ndcY: this._projectedVec.y,
      behindCamera,
      visible: onScreen,
      distance,
    };
```

to:

```js
    return {
      ndcX: this._projectedVec.x,
      ndcY: this._projectedVec.y,
      behindCamera,
      visible: onScreen,
      distance,
      hazard: ring.kind === 'red',
    };
```

- [ ] **Step 4: Make the attract-mode autopilot skip red rings**

In `_autopilotControl()`, change:

```js
  _autopilotControl() {
    const ring = this.ringCourse.rings[0];
    if (!ring) return { turn: 0, pitch: 0, boost: false };
```

to:

```js
  /** Targets the first non-red ring in the buffer -- red rings are hazards the demo
   *  flight shouldn't fly straight through on the menu screen. Falls back to rings[0]
   *  in the (very unlikely) case every buffered ring is red. */
  _autopilotControl() {
    const ring = this.ringCourse.rings.find((r) => r.kind !== 'red') ?? this.ringCourse.rings[0];
    if (!ring) return { turn: 0, pitch: 0, boost: false };
```

- [ ] **Step 5: Write the integration test**

Create `_test-red-ring-flightscene.cjs`:

```js
const { chromium } = require('playwright');

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  const pageErrors = [];
  page.on('pageerror', (err) => pageErrors.push(err.message));

  await page.goto('http://localhost:5173/game/', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#intro-title', { state: 'visible' });
  await page.mouse.move(50, 50);
  await page.mouse.down();
  await page.mouse.up();
  await page.click('#start-btn');
  await page.waitForSelector('#hud:not([hidden])', { state: 'attached' });

  const result = await page.evaluate(async () => {
    const scene = window.__debug.scene;
    const ringCourse = scene.ringCourse;

    // 1) onRedRingHit forwards to the FlightScene callback while playing.
    let hitPayload = null;
    scene.callbacks.onRedRingHit = (p) => { hitPayload = p; };
    ringCourse.onRedRingHit({ position: { x: 1, y: 2, z: 3 } });
    await new Promise((r) => setTimeout(r, 20));

    // 2) _projectNextRing reports hazard: true/false matching the front ring's kind.
    ringCourse.rings[0].kind = 'red';
    const hazardProjection = scene._projectNextRing();
    ringCourse.rings[0].kind = 'amber';
    const amberProjection = scene._projectNextRing();

    // 3) Attract-mode autopilot steers toward the first non-red ring, not rings[0], when
    // rings[0] is red -- exercised through the real _autopilotControl() method (not a
    // re-implementation of the selection logic), by checking it steers toward rings[1]'s
    // true bearing rather than rings[0]'s. Force rings[0] and rings[1] to very different
    // headings so their control outputs are unambiguously distinguishable.
    const prevState = scene.state;
    scene.state = 'intro';
    ringCourse.rings[0].kind = 'red';
    ringCourse.rings[0].center.set(scene.aircraft.position.x + 200, scene.aircraft.position.y, scene.aircraft.position.z);
    ringCourse.rings[1].kind = 'amber';
    ringCourse.rings[1].center.set(scene.aircraft.position.x, scene.aircraft.position.y, scene.aircraft.position.z - 200);
    scene.aircraft.heading = 0; // facing -Z; rings[0] is to the side (+X), rings[1] is straight ahead
    const controlWithRedFirst = scene._autopilotControl();

    // Swap kinds: now rings[0] (the +X one) is amber, rings[1] is red -- autopilot should
    // steer toward rings[0] instead (a strong turn), proving it actually reacts to kind,
    // not just always picking rings[1].
    ringCourse.rings[0].kind = 'amber';
    ringCourse.rings[1].kind = 'red';
    const controlWithRedSecond = scene._autopilotControl();
    scene.state = prevState;

    return {
      hitPayload,
      hazardProjection,
      amberProjection,
      turnWhenRedIsFirst: controlWithRedFirst.turn,
      turnWhenRedIsSecond: controlWithRedSecond.turn,
    };
  });

  console.log('pageErrors:', pageErrors);
  console.log('result:', JSON.stringify(result, null, 2));

  if (pageErrors.length > 0) throw new Error('Page errors occurred: ' + pageErrors.join(', '));

  const r = result;
  const assertions = [
    [r.hitPayload !== null, 'onRedRingHit forwards to FlightScene callback while playing'],
    [r.hazardProjection.hazard === true, '_projectNextRing reports hazard: true for a red front ring'],
    [r.amberProjection.hazard === false, '_projectNextRing reports hazard: false for an amber front ring'],
    // rings[0] to the side (+X) demands a hard turn; rings[1] straight ahead demands ~no turn.
    // When rings[0] is red, the autopilot must skip it and go for rings[1] (turn ~0). When
    // rings[0] is amber and rings[1] is red, it must target rings[0] (a hard turn instead).
    [Math.abs(r.turnWhenRedIsFirst) < 0.2, 'autopilot steers toward the straight-ahead ring, not the red one to the side'],
    [Math.abs(r.turnWhenRedIsSecond) > 0.5, 'autopilot steers toward the to-the-side ring once it is amber (red one is now second)'],
  ];
  const failed = assertions.filter(([ok]) => !ok);
  if (failed.length > 0) {
    throw new Error('Failed: ' + failed.map(([, msg]) => msg).join('; '));
  }

  console.log('red-ring-flightscene: all assertions passed');
  await browser.close();
})();
```

- [ ] **Step 6: Run the test**

Prerequisite: `npm run dev` must already be running in another terminal (same convention as the other Playwright tests in this repo).

Run: `node _test-red-ring-flightscene.cjs`
Expected: `red-ring-flightscene: all assertions passed`

---

### Task 4: `SoundEngine.playRedRingHit()`

**Files:**
- Modify: `src/ui/sound.js` (add a new method near `playMiss`/`playComboBreak`)
- Test: `_test-red-ring-sound.cjs` (new file, Playwright, following the `_test-combo-sound.cjs` pattern)

**Interfaces:**
- Produces: `SoundEngine.playRedRingHit()`, consumed by Task 6 (`Hud.redRingHit()`).

- [ ] **Step 1: Add the method**

In `src/ui/sound.js`, immediately after `playComboBreak()`, add:

```js
  /** Harsh, distinct warning SFX for flying through a red hazard ring -- deliberately
   *  more abrasive than playMiss()/playComboBreak() so a hazard hit reads as
   *  unambiguously bad, even though no score is lost. */
  playRedRingHit() {
    this._noise({ duration: 0.22, gain: 0.22, filterFreq: 900 });
    this._tone({ freq: 180, freqEnd: 70, duration: 0.28, type: 'square', gain: 0.16 });
  }
```

- [ ] **Step 2: Write and run the sound test**

Create `_test-red-ring-sound.cjs`:

```js
const { chromium } = require('playwright');

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  const pageErrors = [];
  page.on('pageerror', (err) => pageErrors.push(err.message));

  await page.goto('http://localhost:5173/game/', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#intro-title', { state: 'visible' });
  await page.mouse.move(50, 50);
  await page.mouse.down();
  await page.mouse.up();
  await page.waitForTimeout(100);

  const result = await page.evaluate(() => {
    const sound = window.__debug.ui.sound;
    const ctx = sound.ctx;
    let oscFreqs = [];
    let bufferSourcesStarted = 0;

    const originalCreateOscillator = ctx.createOscillator.bind(ctx);
    ctx.createOscillator = () => {
      const osc = originalCreateOscillator();
      const originalSetValueAtTime = osc.frequency.setValueAtTime.bind(osc.frequency);
      osc.frequency.setValueAtTime = (value, time) => {
        oscFreqs.push(value);
        return originalSetValueAtTime(value, time);
      };
      return osc;
    };
    const originalCreateBufferSource = ctx.createBufferSource.bind(ctx);
    ctx.createBufferSource = () => {
      const src = originalCreateBufferSource();
      const originalStart = src.start.bind(src);
      src.start = (...args) => { bufferSourcesStarted++; return originalStart(...args); };
      return src;
    };

    sound.playRedRingHit();

    ctx.createOscillator = originalCreateOscillator;
    ctx.createBufferSource = originalCreateBufferSource;
    return { oscFreqs, bufferSourcesStarted };
  });

  console.log('pageErrors:', pageErrors);
  console.log('result:', JSON.stringify(result));

  if (pageErrors.length > 0) throw new Error('Page errors occurred: ' + pageErrors.join(', '));
  if (result.bufferSourcesStarted !== 1) throw new Error(`Expected 1 noise burst, got ${result.bufferSourcesStarted}`);
  if (result.oscFreqs.length !== 1) throw new Error(`Expected 1 scheduled oscillator, got ${result.oscFreqs.length}`);
  if (result.oscFreqs[0] !== 180) throw new Error(`Expected the tone to start at 180Hz, got ${result.oscFreqs[0]}`);

  console.log('red-ring-sound: no page errors, playRedRingHit schedules the expected nodes');
  await browser.close();
})();
```

Prerequisite: `npm run dev` running.

Run: `node _test-red-ring-sound.cjs`
Expected: `red-ring-sound: no page errors, playRedRingHit schedules the expected nodes`

---

### Task 5: `index.html` + `style.css` — hazard styling and the red-ring flash element

**Files:**
- Modify: `index.html:25` (add `#redring-flash` sibling to `#crash-flash`)
- Modify: `src/style.css` (new `#redring-flash` rules, `.reticle.hazard`/`.ring-indicator.hazard` rules, reduced-motion entry)

**Interfaces:**
- Produces: DOM element `#redring-flash`, CSS classes `.hazard` on `#reticle`/`#ring-indicator`, consumed by Task 6 (`Hud`).

- [ ] **Step 1: Add the markup**

In `index.html`, change:

```html
      <div id="danger-vignette" aria-hidden="true" hidden></div>
      <div id="crash-flash" aria-hidden="true" hidden></div>
```

to:

```html
      <div id="danger-vignette" aria-hidden="true" hidden></div>
      <div id="crash-flash" aria-hidden="true" hidden></div>
      <div id="redring-flash" aria-hidden="true" hidden></div>
```

- [ ] **Step 2: Add the flash CSS**

In `src/style.css`, immediately after the existing `#crash-flash` block (after the `@keyframes crash-flash-anim { ... }` closing brace, around line 163), add:

```css
#redring-flash {
  position: absolute;
  inset: 0;
  pointer-events: none;
  z-index: 8;
  background: var(--danger);
  opacity: 0;
}

#redring-flash.flashing {
  animation: redring-flash-anim 260ms var(--ease-out);
}

#redring-flash[hidden] {
  display: none;
}

@keyframes redring-flash-anim {
  0% { opacity: 0.4; }
  100% { opacity: 0; }
}
```

(Deliberately a lower peak opacity and shorter duration than `crash-flash-anim`'s `0.85`/`420ms` — clearly "bad" without feeling as punishing as an actual crash.)

- [ ] **Step 3: Add hazard styling for the reticle**

Immediately after the existing block:

```css
.reticle.locked .corner {
  border-color: var(--accent2);
  filter: drop-shadow(0 0 6px var(--accent2-glow));
}
```

add:

```css
.reticle.hazard .corner {
  border-color: var(--danger);
}

.reticle.hazard.locked .corner {
  border-color: var(--danger);
  filter: drop-shadow(0 0 6px var(--danger-glow));
}

.reticle.hazard::after {
  content: '!';
  position: absolute;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
  font-family: var(--font-mono);
  font-weight: 700;
  font-size: 13px;
  color: var(--danger);
  text-shadow: 0 0 6px var(--danger-glow);
}
```

(The `!` glyph and border-color swap together mean the hazard reticle is never distinguished by color alone.)

- [ ] **Step 4: Add hazard styling for the off-screen indicator**

Immediately after the existing block:

```css
.ring-indicator .chevron::after {
  content: '';
  position: absolute;
  top: 0;
  left: -4px;
  width: 0;
  height: 0;
  border-left: 4px solid transparent;
  border-right: 4px solid transparent;
  border-bottom: 6px solid var(--accent);
  filter: drop-shadow(0 0 6px var(--accent-glow));
}
```

add:

```css
.ring-indicator.hazard .chevron {
  border-bottom-color: var(--danger);
  filter: drop-shadow(0 0 8px var(--danger-glow));
}

.ring-indicator.hazard .chevron::after {
  border-bottom-color: var(--danger);
  filter: drop-shadow(0 0 6px var(--danger-glow));
}

.ring-indicator.hazard .ring-distance::before {
  content: '⚠ ';
}
```

(The `⚠` prefix on the distance label is the non-color cue for the off-screen indicator.)

- [ ] **Step 5: Add the reduced-motion entry**

In the existing `@media (prefers-reduced-motion: reduce)` block, immediately after:

```css
  #crash-flash.flashing {
    animation: none;
    opacity: 0;
  }
```

add:

```css
  #redring-flash.flashing {
    animation: none;
    opacity: 0;
  }
```

- [ ] **Step 6: Visual smoke check**

Run: `npm run dev`, open `http://localhost:5173/game/` in a browser, open devtools console, and run:

```js
document.getElementById('redring-flash').hidden = false;
document.getElementById('redring-flash').classList.add('flashing');
document.getElementById('reticle').classList.add('hazard');
document.getElementById('reticle').hidden = false;
```

Expected: a brief red screen flash plays once; the reticle corners turn red/danger-colored with a small `!` glyph in the center. No console errors.

---

### Task 6: `Hud` — hazard reticle/indicator toggling, `redRingHit()` feedback, combo-break sound suppression

**Files:**
- Modify: `src/ui/hud.js`
- Test: `_test-red-ring-hud.cjs` (new file, Playwright)

**Interfaces:**
- Consumes: `nextRing.hazard` (Task 3), `#redring-flash` (Task 5), `SoundEngine.playRedRingHit()` (Task 4).
- Produces: `Hud.redRingHit()`, `Hud.comboBreak(reason)` (signature change — was `comboBreak()`), consumed by Task 7 (`UI`).

- [ ] **Step 1: Grab the new DOM element in the constructor**

In `src/ui/hud.js`, in the constructor, immediately after:

```js
    this.dangerVignette = document.getElementById('danger-vignette');
    this.dangerWarning = document.getElementById('danger-warning');
```

add:

```js
    this.redRingFlash = document.getElementById('redring-flash');
```

- [ ] **Step 2: Reset the flash element on `hide()` and `reset()`**

In `hide()`, immediately after:

```js
    this.dangerVignette.hidden = true;
    this.dangerWarning.hidden = true;
```

add:

```js
    this.redRingFlash.hidden = true;
```

In `reset()`, immediately after:

```js
    this._locked = false;
    this.reticle.classList.remove('locked');
```

add:

```js
    this.reticle.classList.remove('hazard');
    this.ringIndicator.classList.remove('hazard');
    this.redRingFlash.classList.remove('flashing');
    this.redRingFlash.hidden = true;
```

- [ ] **Step 3: Toggle `.hazard` in `_updateReticleAndIndicator`**

Change:

```js
  _updateReticleAndIndicator(nextRing) {
    if (!nextRing) {
      this.ringIndicator.hidden = true;
      this._setLocked(false);
      return;
    }

    const w = window.innerWidth;
```

to:

```js
  _updateReticleAndIndicator(nextRing) {
    if (!nextRing) {
      this.ringIndicator.hidden = true;
      this._setLocked(false);
      this.reticle.classList.remove('hazard');
      this.ringIndicator.classList.remove('hazard');
      return;
    }

    this.reticle.classList.toggle('hazard', nextRing.hazard);
    this.ringIndicator.classList.toggle('hazard', nextRing.hazard);

    const w = window.innerWidth;
```

- [ ] **Step 4: Suppress the generic combo-break sound for a red-ring reason**

Change:

```js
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

to:

```js
  comboBreak(reason) {
    this.comboBadge.classList.remove('break');
    void this.comboBadge.offsetWidth;
    this.comboBadge.classList.add('break');
    this.comboBadge.dataset.tier = '0';
    this.comboMultEl.textContent = 'x1';
    this.comboStreakEl.textContent = '0 combo';

    // A red-ring hit plays its own dedicated (harsher) sound via redRingHit() -- skip
    // the generic combo-break tone here so the two don't layer on top of each other.
    if (reason !== 'redRing') this.sound?.playComboBreak();
  }
```

- [ ] **Step 5: Add `redRingHit()`**

Immediately after `comboBreak`, add:

```js
  /** Feedback for flying through a red hazard ring: a harsh dedicated sound plus a
   *  brief, mild red screen flash -- distinct from the crash flash (shorter, lower peak
   *  opacity, see style.css) so it reads as clearly "bad" without feeling as punishing
   *  as an actual crash. The combo-badge break animation is driven separately, through
   *  the existing onComboBreak -> comboBreak() path. */
  redRingHit() {
    this.sound?.playRedRingHit();

    this.redRingFlash.hidden = false;
    this.redRingFlash.classList.remove('flashing');
    void this.redRingFlash.offsetWidth;
    this.redRingFlash.classList.add('flashing');
  }
```

- [ ] **Step 6: Write and run the HUD test**

Create `_test-red-ring-hud.cjs`:

```js
const { chromium } = require('playwright');

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  const pageErrors = [];
  page.on('pageerror', (err) => pageErrors.push(err.message));

  await page.goto('http://localhost:5173/game/', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#intro-title', { state: 'visible' });
  await page.mouse.move(50, 50);
  await page.mouse.down();
  await page.mouse.up();
  await page.click('#start-btn');
  await page.waitForSelector('#hud:not([hidden])', { state: 'attached' });

  const result = await page.evaluate(async () => {
    const hud = window.__debug.ui.hud;
    const sound = window.__debug.ui.sound;

    // 1) Hazard toggling on the reticle/indicator via a synthetic nextRing payload.
    hud.updateStats({
      speed: 10, altitude: 50, score: 0, time: 0, distance: 0,
      nextRing: { ndcX: 0, ndcY: 0, behindCamera: false, visible: true, distance: 50, hazard: true },
    });
    const hazardOnReticle = document.getElementById('reticle').classList.contains('hazard');

    hud.updateStats({
      speed: 10, altitude: 50, score: 0, time: 0, distance: 0,
      nextRing: { ndcX: 0, ndcY: 0, behindCamera: false, visible: true, distance: 50, hazard: false },
    });
    const hazardClearedOnReticle = document.getElementById('reticle').classList.contains('hazard');

    // 2) comboBreak('redRing') skips the generic sound; any other reason plays it.
    let comboBreakCalls = 0;
    const originalPlayComboBreak = sound.playComboBreak.bind(sound);
    sound.playComboBreak = () => { comboBreakCalls++; return originalPlayComboBreak(); };
    hud.comboBreak('redRing');
    const callsAfterRedRingReason = comboBreakCalls;
    hud.comboBreak('miss');
    const callsAfterMissReason = comboBreakCalls;
    sound.playComboBreak = originalPlayComboBreak;

    // 3) redRingHit() triggers the flash element and the dedicated sound.
    let redRingHitSoundCalls = 0;
    const originalPlayRedRingHit = sound.playRedRingHit.bind(sound);
    sound.playRedRingHit = () => { redRingHitSoundCalls++; return originalPlayRedRingHit(); };
    hud.redRingHit();
    const flashHiddenAfterHit = document.getElementById('redring-flash').hidden;
    const flashHasClassAfterHit = document.getElementById('redring-flash').classList.contains('flashing');
    sound.playRedRingHit = originalPlayRedRingHit;

    return {
      hazardOnReticle,
      hazardClearedOnReticle,
      callsAfterRedRingReason,
      callsAfterMissReason,
      redRingHitSoundCalls,
      flashHiddenAfterHit,
      flashHasClassAfterHit,
    };
  });

  console.log('pageErrors:', pageErrors);
  console.log('result:', JSON.stringify(result, null, 2));

  if (pageErrors.length > 0) throw new Error('Page errors occurred: ' + pageErrors.join(', '));

  const r = result;
  const assertions = [
    [r.hazardOnReticle === true, 'reticle gets .hazard when nextRing.hazard is true'],
    [r.hazardClearedOnReticle === false, 'reticle drops .hazard when nextRing.hazard is false'],
    [r.callsAfterRedRingReason === 0, "comboBreak('redRing') must not play the generic combo-break sound"],
    [r.callsAfterMissReason === 1, "comboBreak('miss') must still play the generic combo-break sound"],
    [r.redRingHitSoundCalls === 1, 'redRingHit() plays the dedicated sound exactly once'],
    [r.flashHiddenAfterHit === false, 'redRingHit() un-hides the flash element'],
    [r.flashHasClassAfterHit === true, 'redRingHit() adds the .flashing class'],
  ];
  const failed = assertions.filter(([ok]) => !ok);
  if (failed.length > 0) {
    throw new Error('Failed: ' + failed.map(([, msg]) => msg).join('; '));
  }

  console.log('red-ring-hud: all assertions passed');
  await browser.close();
})();
```

Prerequisite: `npm run dev` running.

Run: `node _test-red-ring-hud.cjs`
Expected: `red-ring-hud: all assertions passed`

---

### Task 7: `UI` wiring — `redRingHit()`, pass `reason` through `comboBreak`

**Files:**
- Modify: `src/ui/UI.js`

**Interfaces:**
- Consumes: `Hud.redRingHit()`, `Hud.comboBreak(reason)` (Task 6).
- Produces: `UI.redRingHit(payload)`, `UI.comboBreak(payload)` (now forwards `payload.reason`), consumed by Task 8 (`main.js`).

- [ ] **Step 1: Forward `reason` in `comboBreak`**

Change:

```js
  comboBreak(payload) {
    this.hud.comboBreak(payload);
  }
```

to:

```js
  comboBreak(payload) {
    this.hud.comboBreak(payload?.reason);
  }
```

- [ ] **Step 2: Add `redRingHit`**

Immediately after `miss()`, add:

```js
  /** payload ({ position }) is currently unused here beyond triggering feedback --
   *  kept on the signature since RingCourse already emits it, for future features
   *  (e.g. a world-space effect at the hit location) to consume without re-plumbing. */
  redRingHit(payload) {
    this.hud.redRingHit();
  }
```

- [ ] **Step 3: Manual verification**

Run: `npm run dev`, open the game, open devtools console after clicking Take Off, and run:

```js
window.__debug.ui.hud.comboIncrement({ combo: 3, multiplier: 2 }); // build up a visible combo badge
window.__debug.scene.ringCourse.onRedRingHit({ position: { x: 0, y: 0, z: 0 } });
```

Expected: no console errors. (Full end-to-end wiring, including the `state === 'playing'` gate in `FlightScene`, is covered by Task 9's playthrough test.)

---

### Task 8: `main.js` — wire `onRedRingHit`

**Files:**
- Modify: `src/main.js:7-15`

**Interfaces:**
- Consumes: `FlightScene` config option `onRedRingHit` (Task 3), `UI.redRingHit(payload)` (Task 7).

- [ ] **Step 1: Add the wire-up**

Change:

```js
const scene = new FlightScene(container, {
  onStats: (stats) => ui.updateStats(stats),
  onRingPass: (score, points, passed) => ui.ringPass(score, points, passed),
  onMiss: () => ui.miss(),
  onComboIncrement: (payload) => ui.comboIncrement(payload),
  onComboBreak: (payload) => ui.comboBreak(payload),
  onAltitudeDanger: (severity) => ui.altitudeDanger(severity),
  onCrash: (result) => ui.showCrash(result),
});
```

to:

```js
const scene = new FlightScene(container, {
  onStats: (stats) => ui.updateStats(stats),
  onRingPass: (score, points, passed) => ui.ringPass(score, points, passed),
  onMiss: () => ui.miss(),
  onComboIncrement: (payload) => ui.comboIncrement(payload),
  onComboBreak: (payload) => ui.comboBreak(payload),
  onRedRingHit: (payload) => ui.redRingHit(payload),
  onAltitudeDanger: (severity) => ui.altitudeDanger(severity),
  onCrash: (result) => ui.showCrash(result),
});
```

- [ ] **Step 2: Smoke check**

Run: `npm run dev`, open `http://localhost:5173/game/`. Expected: page loads with no console errors (this is purely additive wiring, verified end-to-end by Task 9).

---

### Task 9: End-to-end playthrough smoke test

**Files:**
- Test: `_test-red-ring-playthrough.cjs` (new file, Playwright, following the real-physics autopilot pattern from `_test-distance-playthrough.cjs`)

**Interfaces:**
- Consumes: everything from Tasks 1-8.

- [ ] **Step 1: Write the playthrough test**

Create `_test-red-ring-playthrough.cjs`:

```js
const { chromium } = require('playwright');

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  const pageErrors = [];
  page.on('pageerror', (err) => pageErrors.push(err.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error') pageErrors.push('console.error: ' + msg.text());
  });

  await page.goto('http://localhost:5173/game/', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#intro-title', { state: 'visible' });
  await page.mouse.move(50, 50);
  await page.mouse.down();
  await page.mouse.up();
  await page.click('#start-btn');
  await page.waitForSelector('#hud:not([hidden])', { state: 'attached' });

  const summary = await page.evaluate(async () => {
    const scene = window.__debug.scene;
    const ringCourse = scene.ringCourse;

    // Fly the real player-controlled loop with the real autopilot steering (same
    // technique the existing distance/combo playthrough smoke tests use), so rings are
    // actually crossed through real physics, not direct API calls.
    scene.input.get = () => scene._autopilotControl();

    let sawRed = false;
    let sawHazardClassWhileRedWasNext = false;
    let redRingHitFired = 0;
    let comboBrokeByRedRing = 0;
    let scoreBeforeAnyHit = null;
    let scoreAfterFirstHit = null;

    const originalOnRedRingHit = ringCourse.onRedRingHit;
    ringCourse.onRedRingHit = (p) => {
      redRingHitFired++;
      if (scoreBeforeAnyHit === null) scoreBeforeAnyHit = ringCourse.score;
      originalOnRedRingHit(p);
      scoreAfterFirstHit = ringCourse.score;
    };
    const originalOnComboBreak = ringCourse.onComboBreak;
    ringCourse.onComboBreak = (p) => {
      if (p.reason === 'redRing') comboBrokeByRedRing++;
      originalOnComboBreak(p);
    };

    const maxFrames = 3000;
    for (let i = 0; i < maxFrames; i++) {
      await new Promise((r) => requestAnimationFrame(r));
      if (scene.state === 'crashed') break;
      if (ringCourse.rings.some((r) => r.kind === 'red')) sawRed = true;
      if (ringCourse.rings[0] && ringCourse.rings[0].kind === 'red') {
        if (document.getElementById('reticle').classList.contains('hazard') ||
            document.getElementById('ring-indicator').classList.contains('hazard')) {
          sawHazardClassWhileRedWasNext = true;
        }
      }
      if (redRingHitFired >= 2) break; // enough signal, stop early
    }

    return {
      sawRed,
      sawHazardClassWhileRedWasNext,
      redRingHitFired,
      comboBrokeByRedRing,
      scoreBeforeAnyHit,
      scoreAfterFirstHit,
    };
  });

  console.log('pageErrors:', pageErrors);
  console.log('summary:', JSON.stringify(summary, null, 2));

  if (pageErrors.length > 0) throw new Error('Page errors occurred: ' + pageErrors.join(', '));

  const assertions = [
    [summary.sawRed === true, 'red rings actually spawn into the course during real play'],
    [summary.sawHazardClassWhileRedWasNext === true, 'the reticle/indicator show the hazard class while a red ring is next'],
  ];
  if (summary.redRingHitFired > 0) {
    assertions.push([summary.comboBrokeByRedRing === summary.redRingHitFired, "every red-ring hit breaks the combo with reason 'redRing'"]);
    assertions.push([summary.scoreAfterFirstHit === summary.scoreBeforeAnyHit, 'a red-ring hit never changes the score']);
  }
  const failed = assertions.filter(([ok]) => !ok);
  if (failed.length > 0) {
    throw new Error('Failed: ' + failed.map(([, msg]) => msg).join('; '));
  }

  console.log('red-ring-playthrough: all assertions passed');
  await browser.close();
})();
```

- [ ] **Step 2: Run the full test suite one final time**

Prerequisite: `npm run dev` running in another terminal.

Run each of the following and confirm every one prints its own `all assertions passed` / `all passed` line with no thrown errors:

```
node _test-rings-combo.mjs
node _test-red-rings.mjs
node _test-red-ring-flightscene.cjs
node _test-red-ring-sound.cjs
node _test-red-ring-hud.cjs
node _test-red-ring-playthrough.cjs
```

This confirms: amber rings are unaffected, the core hit/avoid/spawn logic is correct, `FlightScene` wiring and the attract-mode autopilot fix hold, the dedicated sound fires correctly, the HUD hazard/flash/sound-suppression behavior is correct, and the whole feature works end-to-end under real physics.

---

## Self-Review Notes

- **Spec coverage:** spawn mixing + `spawnChance` (Task 1, 2), red-ring hit breaks combo via `breakCombo`/no score loss/no crash (Task 2), avoiding is neutral (Task 2), amber unchanged (Task 2, verified against existing `_test-rings-combo.mjs`), visual distinctiveness beyond hue (Task 2 mesh/pulse, Task 5 CSS glyphs), reticle/indicator hazard cue (Task 3, 5, 6), sound + flash feedback on hit (Task 4, 5, 6), single-fire pass detection (reuses existing crossing math, tested in Task 2), `onRedRingHit` event (Task 2, 3, 7, 8), attract-mode autopilot fix (Task 3), hit-radius invariance to `tubeScale` (Task 2 test). All spec sections have a corresponding task.
- **No placeholders:** every step has literal code, no "TBD"/"add validation"/deferred steps.
- **Type/name consistency checked:** `Ring.kind`, `RingCourse.onRedRingHit`, `_hitRedRing`, `FlightScene.callbacks.onRedRingHit`, `nextRing.hazard`, `Hud.redRingHit()`, `Hud.comboBreak(reason)`, `UI.redRingHit(payload)`, `UI.comboBreak(payload)` all match exactly between the task that defines them and every task that consumes them.
- **No git commands anywhere in this plan** — the "Global Constraints" section and the standard plan-execution skill both need to respect this; if the executing skill's default step template includes a commit step, skip it.
