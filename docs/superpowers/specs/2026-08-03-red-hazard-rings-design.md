# Red Hazard Rings — Design

Status: Approved
Date: 2026-08-03

## Goal

Add red hazard rings mixed into the existing amber ring course. Flying through one breaks
the combo (via the existing `breakCombo()` hook) with clear negative feedback; avoiding one
is neutral. No score loss, no crash, no changes to flight physics, terrain, or collision.
Reuses the existing ring spawn/pass-detection/combo system as much as possible.

## Config

New `CONFIG.redRings` block in `config.js`:

```js
redRings: {
  spawnChance: 0.18, // fraction of newly spawned rings that are red hazards
  color: 0xff3b3b,
  emissiveIntensity: 1.6, // slightly hotter base than amber's 1.4 so the pulse reads clearly
  tubeScale: 1.15, // red ring's tubeRadius = rings.tubeRadius * this — a shape cue, not just color
  pulseSpeed: 4.5, // rad/s of the emissive hazard-light pulse
  pulseAmount: 0.6, // +/- swing around emissiveIntensity
},
```

## Ring kind + mesh

`Ring` gains a `kind` field (`'amber' | 'red'`), decided once at spawn time in
`RingCourse._spawnNext()`:

```js
const kind = Math.random() < CONFIG.redRings.spawnChance ? 'red' : 'amber';
```

`buildRingMesh(kind)` is parametrized: red rings use `CONFIG.redRings.color` for both
`color`/`emissive`, `emissiveIntensity` from config, and a torus tube radius scaled by
`tubeScale`. Everything else (segments, metalness, roughness, bloom via emissive) stays
identical to today's single mesh path.

Red rings additionally pulse: `Ring.update(now)` (no-op for amber) oscillates
`emissiveIntensity` sinusoidally using `pulseSpeed`/`pulseAmount`, called for every ring in
`RingCourse.rings` from `RingCourse.update()`. Cheap — the buffer is only `bufferCount` (5)
rings.

Combined, red rings are distinguishable from amber by color, base brightness, tube
thickness, and animation — not hue alone (colorblind-safe).

## Pass / avoid detection

Reuses the exact same crossing-plane math already in `RingCourse.update()`
(`prevAlong < 0 && along >= 0`, lateral offset from the ring axis, `strayDistance`
abandon-detection) — no new geometry or timing logic. Only the outcome branches on
`ring.kind`:

- **Amber ring** — unchanged: pass (`lateral < R.radius`) calls `_passRing()`; miss
  (off-center crossing, or abandoned past `strayDistance`) calls `_missRing()`
  (`onMiss` + `breakCombo('miss')`).
- **Red ring, flown through center** (`lateral < R.radius`) — new `_hitRedRing(ring)`:
  emits `onRedRingHit({ position: ring.center.clone() })`, then calls the existing
  `breakCombo('redRing')`. No score change; `breakCombo` already no-ops harmlessly if
  combo is already 0.
- **Red ring, avoided** (off-center crossing, or abandoned past `strayDistance`) —
  silent no-op: no `onMiss`, no `breakCombo` call, no event. Missing/dodging a hazard is
  neutral, not a miss.

Both branches still call the existing `_advance()` / `_reseedAhead()` afterward exactly as
today, so buffer refill and re-seeding on stray is untouched.

`breakCombo()` continues to fire exactly once per resolved crossing (never both a
`_missRing` and a `_hitRedRing` on the same ring) since each ring resolves through exactly
one of the branches above, matching the "fires exactly once" guarantee the amber path
already has.

## Event plumbing

New `onRedRingHit` callback, threaded the same way the other ring events are:

`RingCourse.onRedRingHit` → `FlightScene` wraps it exactly like `onComboBreak`/`onMiss`
(gated to `if (this.state === 'playing')`) → new `callbacks.onRedRingHit` → `UI.redRingHit(payload)`
→ `Hud.redRingHit()` → main.js wires `onRedRingHit: () => ui.redRingHit()`.

## Feedback on hit

`Hud.redRingHit()`:
- Plays a new `SoundEngine.playRedRingHit()` — a harsh, distinct SFX (noise burst +
  descending square-wave tone), clearly different from `playMiss()`/`playComboBreak()`.
- Triggers a one-shot red screen flash: new `#redring-flash` element in `index.html`,
  styled in `style.css` reusing the exact remove/reflow/add `.flashing` class pattern
  already used for `#crash-flash`, but shorter and less intense (lower peak opacity,
  shorter duration) so it reads as "bad" without feeling as punishing as a crash.

The existing `onComboBreak` path still fires independently (as it always has for any
`breakCombo()` call) and still plays the combo-break badge break animation. To avoid two
sounds firing on the same event, `Hud.comboBreak(reason)` skips its own
`sound.playComboBreak()` call when `reason === 'redRing'` (the dedicated red-ring sound
covers audio feedback for that case).

## Reticle / off-screen indicator

`FlightScene._projectNextRing()` adds a `hazard: ring.kind === 'red'` boolean to its return
payload (alongside `ndcX`/`ndcY`/`behindCamera`/`visible`/`distance`, already computed for
whichever ring is `rings[0]`).

`Hud._updateReticleAndIndicator(nextRing)` toggles a `.hazard` class on `#reticle` and
`#ring-indicator` based on `nextRing.hazard` (cleared when `nextRing` is null, alongside the
existing `_setLocked(false)` reset). CSS (`style.css`) adds:
- `.reticle.hazard .corner` — border color switches to `var(--danger)`.
- `.ring-indicator.hazard .chevron` — fill/glow switches to `var(--danger)`.
- A small warning-glyph addition (e.g. a `::before`/`::after` content marker) on both
  hazard variants, so the distinction isn't color-only even for the on-screen reticle and
  the off-screen chevron.

## Testing

Extend `_test-rings-combo.mjs` (or a new `_test-red-rings.mjs` following the same
in-process `RingCourse` + synthetic plane-position pattern already used there) to cover:
- A ring forced to `kind = 'red'` flown through center → `onRedRingHit` fires once,
  `breakCombo('redRing')` fires once, `combo` resets to 0, score is unchanged.
- The same red ring flown past off-center → no `onRedRingHit`, no `onComboBreak`, combo
  unchanged.
- A red ring abandoned past `strayDistance` → no `onComboBreak`, no `onMiss`.
- Amber-ring behavior (existing tests) is unaffected.
- Spawn distribution: over many `_spawnNext()` calls, the observed red fraction is close
  to `CONFIG.redRings.spawnChance` (statistical/tolerance check, not exact).

## Attract-mode autopilot must not steer through hazards

`FlightScene._autopilotControl()` only runs during `state === 'intro'` (the menu/attract
demo flight) and currently always targets `this.ringCourse.rings[0]` unconditionally. Left
as-is, the attract-mode demo would periodically fly the plane straight through a red ring —
demonstrating exactly the thing players are meant to avoid, on the menu screen no less.

Fix: `_autopilotControl()` targets the first non-red ring in the buffer instead of always
`rings[0]`:

```js
const ring = this.ringCourse.rings.find((r) => r.kind !== 'red') ?? this.ringCourse.rings[0];
```

The fallback to `rings[0]` covers the (extremely unlikely, but possible at `spawnChance`
values approaching 1) edge case where every buffered ring is red — better to fly toward
something than freeze. This only affects `state === 'intro'` steering; gameplay
(`state === 'playing'`) is driven entirely by player input and untouched, and pass/avoid
resolution in `RingCourse.update()` still always resolves `rings[0]` regardless of what the
autopilot is steering toward — if the demo flight passes near/through a red ring it didn't
target, that resolves as a normal avoid or hit exactly per the rules above (harmless either
way pre-game: combo is 0, and `onRedRingHit`/`onComboBreak` callbacks are gated to
`state === 'playing'`).

## Hit-test radius must not grow with the visual tube

Red rings render with a thicker tube (`tubeScale`), but the pass/avoid threshold is the
ring's opening radius, `CONFIG.rings.radius` — a single config constant already shared by
every ring regardless of kind, completely independent of `tubeRadius`/`tubeScale`. The
implementation must not introduce any per-ring or per-kind hit-radius (e.g. never compute
the threshold from `ring.tubeRadius` or a scaled variant) — `_hitRedRing`'s `lateral < R.radius`
check uses exactly the same `R.radius` constant the amber path already uses. A bigger visual
tube only changes what the hazard looks like, never what counts as "through" it, so a
near-miss of a red ring never mis-registers as a hit because the ring rendered thicker.

Test coverage adds an explicit check for this: a red ring crossed at `lateral = R.radius - 1`
counts as a hit, and the same red ring crossed at `lateral = R.radius + 1` counts as
avoided — identical thresholds to the amber off-center-miss test already in
`_test-rings-combo.mjs`, confirming `tubeScale` has no effect on the numeric threshold.

## Out of scope

- No changes to flight physics, terrain, or collision.
- No score penalty of any kind for hitting a red ring.
