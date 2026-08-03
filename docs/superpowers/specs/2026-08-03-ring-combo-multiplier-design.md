# Ring Combo / Multiplier System — Design

Status: Approved
Date: 2026-08-03

## Goal

Add a combo/multiplier scoring system to the ring-flying gameplay, with a polished HUD
readout and game-feel touches (pop, escalating glow, rising chime pitch, break feedback).
Scoring + UI only — flight physics, terrain, collision, and ring spawn/pass mechanics are
untouched, with one narrow exception (see "Miss-detection fix" below).

## Config

New `CONFIG.combo` block in `config.js`:

```js
combo: {
  basePoints: 1,
  tierThresholds: [2, 5, 9, 14], // streak length -> multiplier 2x, 3x, 4x, 5x
  maxMultiplier: 5,
  timeout: { enabled: false, seconds: 12 }, // dormant: combo decay if no ring passed in N seconds
  hudPlacement: 'score', // 'score' | 'reticle' — where the combo badge renders
},
```

All tuning knobs live here so they can be adjusted without touching logic.

## Miss-detection fix (prerequisite)

`RingCourse.update()` in `rings.js` has two ways a ring resolves without being passed:

1. The plane crosses the ring's plane off-center (`prevAlong < 0 && along >= 0`, lateral
   distance ≥ radius) — this already calls `onMiss()`, fires exactly once (the ring is
   `shift()`'d out immediately after), and is robust to large `dt` frame jumps.
2. The plane strays far enough (`Math.abs(along) > R.strayDistance`) without ever crossing
   the ring's plane — `_reseedAhead()` silently disposes the front ring and reseeds the
   course, with **no** `onMiss()` call.

Path 2 means a player can currently avoid a "miss" by veering away from a ring instead of
flying through it off-center — which would let them dodge a combo break entirely. Fix:
`_reseedAhead()` calls `onMiss()` once for the abandoned front ring (only the front,
in-progress ring — the rest of the discarded buffer was never attempted) before disposing
it. This is a notification-only addition; it does not change spawn timing, ring positions,
or collision.

## Combo state (rings.js)

`RingCourse` gains:

- `combo` (current streak), `multiplier` (current, 1..maxMultiplier), `bestComboRun` (peak
  streak this run, for the crash-screen "best combo" persistence check).
- `onComboIncrement`, `onComboBreak`, `onMultiplierTierUp` — public assignable callback
  hooks, matching the existing `onScore` / `onMiss` pattern (no new event-bus system).
- `breakCombo(reason)` — public method. No-ops if `combo === 0` (avoids redundant
  break events/sounds firing on top of an already-broken combo). Otherwise resets
  `combo` to 0 and `multiplier` to 1, and fires `onComboBreak({ reason, brokenCombo,
  brokenMultiplier })`. Exposed so future red/special rings can call it directly.
- Optional timeout (off by default): if `CONFIG.combo.timeout.enabled`, `update()` tracks
  elapsed time since the last ring pass and calls `breakCombo('timeout')` once it exceeds
  `timeout.seconds`.

On a ring pass:
1. `combo += 1`.
2. Recompute `multiplier` from `tierThresholds` (highest threshold ≤ combo, plus 1),
   clamped to `maxMultiplier`. If it rose, fire `onMultiplierTierUp({ multiplier })`.
3. `score += basePoints * multiplier` (score remains the single source of truth; the
   multiplier only scales how fast it grows — a miss never subtracts points).
4. `bestComboRun = max(bestComboRun, combo)`.
5. Fire `onComboIncrement({ combo, multiplier, points })`.

On a miss (from either detection path above): `breakCombo('miss')`.

## FlightScene / main.js wiring

- New callbacks `onComboIncrement`, `onComboBreak`, `onMultiplierTierUp` forwarded from
  `RingCourse` the same way `onRingPass`/`onMiss` already are, gated to
  `state === 'playing'`.
- `onStats` payload gains `combo` and `multiplier`.
- `onCrash` result gains `bestCombo: this.ringCourse.bestComboRun`.

## Persistence

New `ui/bestCombo.js`, mirroring `ui/bestScore.js`:

```js
const BEST_COMBO_KEY = 'nightfall.bestCombo';
export function getBestCombo() // -> { streak, multiplier }
export function submitCombo(streak, multiplier) // persists if streak > current best, returns whether it was a new best
```

Submitted at crash (`GameOver.show`), alongside the existing `submitScore`.

## HUD

- Combo badge markup added under `#stat-score` in `index.html`: multiplier (`x{n}`) and
  streak count, mono font, tabular numerals.
- `CONFIG.combo.hudPlacement` controls whether the badge is appended under the score
  cluster (`'score'`, default) or a separate fixed element positioned near the reticle
  (`'reticle'`) — `hud.js` reads this at construction and mounts/positions accordingly, so
  it's a single config flip to A/B.
- `data-tier` attribute (0–4) on the badge drives CSS color/glow escalation, reusing
  `--accent`/`--accent2` tokens — warmer, stronger glow, subtle pulse at higher tiers.
- On each ring pass: scale-punch pop (existing `.pop`-keyframe pattern) plus a tier-scaled
  glow pulse.
- On combo break: `.break` class triggers a quick shatter/flash/desaturate/fade, then the
  badge resets to `x1`, `data-tier="0"`.
- All animations respect `prefers-reduced-motion` via the existing media query block in
  `style.css` — damped, not removed.
- Best combo shown on the intro screen (next to "Best" score) and the crash screen, as
  "Best Combo x{mult} · {streak}".

## Sound

- `sound.js` `playRingPass(tier)` — pitch scales up with tier instead of the current flat
  pitch.
- New `playComboBreak()` — short downward, non-harsh tone. Only played when an actual
  combo (`> 0`) was broken; a miss on an already-zero combo just plays the existing
  `playMiss`, no extra sound layered on.
- Both respect the existing mute toggle via `_tone`/`_noise`'s muted-check — no new mute
  plumbing needed.

## Out of scope

- Red/special ring gameplay itself — only the `breakCombo()` hook and events they'll use.
- Any change to flight physics, terrain, collision, or ring spawn/pass geometry beyond the
  one-line miss-notification fix above.
