import * as THREE from 'three';
import { CONFIG } from './config.js';
import { TerrainPatch, terrainHeight } from './terrain.js';
import { loadTerrainTextures } from './terrainTextures.js';
import { Sky, SUN_DIRECTION } from './sky.js';
import { Water } from './water.js';
import { Aircraft } from './aircraft.js';
import { RingCourse } from './rings.js';
import { InputController } from './input.js';
import { ChaseCamera } from './camera.js';
import { PostFX } from './postfx.js';
import { EnvironmentLighting } from './envLighting.js';

const START_HEADING = 0;
const WORLD_UP = new THREE.Vector3(0, 1, 0);

function mergeConfig(overrides) {
  const merged = { ...CONFIG };
  for (const key of Object.keys(overrides || {})) {
    merged[key] = { ...CONFIG[key], ...overrides[key] };
  }
  return merged;
}

/**
 * Self-contained, framework-agnostic dusk flight scene.
 * Usage: const scene = new FlightScene(container); scene.start();
 */
export class FlightScene {
  constructor(container, config = {}) {
    this.container = container;
    this.config = mergeConfig(config);
    this.callbacks = {
      onStats: config.onStats ?? (() => {}),
      onCrash: config.onCrash ?? (() => {}),
      onRingPass: config.onRingPass ?? (() => {}),
      onMiss: config.onMiss ?? (() => {}),
      onComboIncrement: config.onComboIncrement ?? (() => {}),
      onComboBreak: config.onComboBreak ?? (() => {}),
      onMultiplierTierUp: config.onMultiplierTierUp ?? (() => {}),
      onRedRingHit: config.onRedRingHit ?? (() => {}),
      onSpecialRingHit: config.onSpecialRingHit ?? (() => {}),
      onShieldConsumed: config.onShieldConsumed ?? (() => {}),
      onAltitudeDanger: config.onAltitudeDanger ?? (() => {}),
      onImpact: config.onImpact ?? (() => {}),
    };
    this._prevDanger = 0;
    this._projectedVec = new THREE.Vector3();
    // Scratch state for the autopilot's red-ring dodge (see _autopilotControl /
    // _redAvoidancePoint) -- reused every frame instead of allocating fresh vectors.
    this._autopilotTarget = new THREE.Vector3();
    this._autopilotLateral = new THREE.Vector3();

    this.reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    this._buildRenderer();
    this._buildScene();

    this.state = 'intro'; // 'intro' | 'playing' | 'crashBeat' | 'crashed'
    this._running = false;
    this._rafId = null;
    this._lastTime = 0;
    this.flightTime = 0;
    this.distance = 0;
    this._prevDistancePos = new THREE.Vector2();

    // 'crashBeat' bookkeeping: the aircraft is already frozen by the collision test, but
    // camera/terrain/water keep animating at a slowed timescale for a short, skippable
    // beat before onCrash fires and the game-over card appears. See _update()'s
    // 'crashBeat' branch and _endCrashBeat().
    this._crashBeatElapsed = 0;
    this._pendingCrashResult = null;
    this._skipCrashBeat = false;

    this._onResize = this._onResize.bind(this);
    this._onVisibility = this._onVisibility.bind(this);
    this._onBlur = this._onBlur.bind(this);
    this._onFocus = this._onFocus.bind(this);
    this._onCrashBeatSkip = this._onCrashBeatSkip.bind(this);
    this._tick = this._tick.bind(this);
  }

  _buildRenderer() {
    // antialias intentionally omitted: it requests a multisampled default framebuffer,
    // but with PostFX's EffectComposer in the loop, every frame renders to the
    // composer's own (non-multisampled) render target instead — the canvas's MSAA buffer
    // is allocated and never used. SMAAPass (see postfx.js) is what actually
    // antialiases the final image. Dropping this is a pure VRAM/setup-cost saving with
    // zero effect on the rendered frame.
    const renderer = new THREE.WebGLRenderer({ powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, this.config.render.dprCap));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = this.config.render.exposure;
    this.renderer = renderer;
    this.container.appendChild(renderer.domElement);
  }

  _buildScene() {
    const scene = new THREE.Scene();
    const fogColor = new THREE.Color(this.config.colors.fogHorizon);
    scene.fog = new THREE.FogExp2(fogColor, this.config.render.fogDensity);
    this.scene = scene;

    const width = this.container.clientWidth || window.innerWidth;
    const height = this.container.clientHeight || window.innerHeight;
    this.camera = new THREE.PerspectiveCamera(
      this.config.render.cameraFov,
      width / height,
      0.1,
      this.config.render.cameraFar
    );

    this.sun = new THREE.DirectionalLight(this.config.render.sunLightColor, this.config.render.sunIntensity);
    this.sun.position.copy(SUN_DIRECTION).multiplyScalar(500);
    scene.add(this.sun);

    this.hemi = new THREE.HemisphereLight(this.config.colors.fogHorizon, 0x0a0c14, this.config.render.hemiIntensity);
    scene.add(this.hemi);

    // Flat fill so terrain facing away from the sun doesn't crush to pure black.
    this.ambient = new THREE.AmbientLight(0xffffff, this.config.render.ambientIntensity);
    scene.add(this.ambient);

    this.envLighting = new EnvironmentLighting(this.renderer, scene, this.config);

    this.sky = new Sky(scene);
    this.water = new Water(scene);
    this.terrain = new TerrainPatch(scene, this.renderer);
    this.aircraft = new Aircraft(scene);
    this.ringCourse = new RingCourse(scene);
    // The ring course keeps spawning/scoring even during the autopilot intro cinematic
    // (so it stays populated ahead of the plane); gate the juice callbacks to real play
    // so ring-pass/miss SFX and HUD pops don't fire while the player is on the start screen.
    this.ringCourse.onScore = (score, points, passed) => {
      if (this.state === 'playing') this.callbacks.onRingPass(score, points, passed);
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
    this.ringCourse.onRedRingHit = (payload) => {
      if (this.state === 'playing') this.callbacks.onRedRingHit(payload);
    };
    this.ringCourse.onSpecialRingHit = (payload) => {
      if (this.state === 'playing') this.callbacks.onSpecialRingHit(payload);
    };
    this.ringCourse.onShieldConsumed = (payload) => {
      if (this.state === 'playing') this.callbacks.onShieldConsumed(payload);
    };

    this.chaseCamera = new ChaseCamera(this.camera);
    this.input = new InputController(this.renderer.domElement, document.getElementById('boost-btn'));

    this.terrain.update(0, 0);
    this.water.update(0, 0, 0);
    this.chaseCamera.snapTo(this.aircraft);

    // Async, non-blocking: terrain keeps its current vertex-color shading until (and
    // unless) the PBR maps resolve, so a slow or failed load never hides the land.
    this.terrainTextures = null;
    loadTerrainTextures(this.renderer)
      .then((textures) => {
        this.terrainTextures = textures;
        this.terrain.applyTextures(textures);
      })
      .catch((err) => {
        console.error('Terrain PBR textures failed to load; keeping vertex-color shading.', err);
      });

    this.renderer.setSize(width, height);
    this.postfx = new PostFX(this.renderer, this.scene, this.camera, width, height, this.config.render.bloom);
  }

  start() {
    if (this._running) return;
    this._running = true;
    this._lastTime = performance.now();

    window.addEventListener('resize', this._onResize);
    document.addEventListener('visibilitychange', this._onVisibility);
    window.addEventListener('blur', this._onBlur);
    window.addEventListener('focus', this._onFocus);
    window.addEventListener('pointerdown', this._onCrashBeatSkip);
    window.addEventListener('keydown', this._onCrashBeatSkip);

    this._rafId = requestAnimationFrame(this._tick);
  }

  /** Lets a click/key cut the crash beat short and jump straight to the game-over card —
   *  players see this beat constantly, so it must never feel like it's holding them back.
   *  No-ops outside 'crashBeat' so it's safe to leave attached for the scene's lifetime. */
  _onCrashBeatSkip() {
    if (this.state === 'crashBeat') this._skipCrashBeat = true;
  }

  pause() {
    if (!this._running) return;
    this._running = false;
    if (this._rafId !== null) cancelAnimationFrame(this._rafId);
    this._rafId = null;
  }

  resume() {
    if (this._running) return;
    this._running = true;
    this._lastTime = performance.now();
    this._rafId = requestAnimationFrame(this._tick);
  }

  /**
   * Transitions from the intro cinematic into player-controlled flight. Deliberately
   * does not touch the aircraft's transform or the ring course: the player takes over
   * flight exactly where the autopilot was, instead of cutting back to a fixed start.
   */
  takeOff() {
    this.ringCourse.restartRun();
    this.input.reset();
    this.flightTime = 0;
    this._resetDistance();
    this.state = 'playing';
  }

  /**
   * Freezes gameplay (input, physics, ring scoring) without touching the render loop —
   * distinct from pause()/resume() above, which start/stop the rAF loop itself for
   * tab-visibility handling. This is a `state` transition instead, so it composes safely
   * with that: if the tab loses focus while paused, the rAF loop also stops as normal,
   * and on refocus it resumes rendering a still-paused (frozen) scene rather than
   * silently un-pausing gameplay behind the pause screen.
   */
  pauseGame() {
    if (this.state !== 'playing') return;
    this.state = 'paused';
  }

  /** Reverses pauseGame(); a no-op if the game isn't currently paused. */
  resumeGame() {
    if (this.state !== 'paused') return;
    this.state = 'playing';
  }

  /** Full reset after a crash. */
  retry() {
    this.aircraft.reset();
    this.ringCourse.reset(this.aircraft.position, START_HEADING);
    this.input.reset();
    this.flightTime = 0;
    this._resetDistance();
    this._pendingCrashResult = null;
    this.state = 'playing';
  }

  /** Returns from a crashed run to the autopilot intro cinematic. */
  returnToMenu() {
    this.aircraft.reset();
    this.ringCourse.reset(this.aircraft.position, START_HEADING);
    this.input.reset();
    this.flightTime = 0;
    this._resetDistance();
    this._pendingCrashResult = null;
    this.state = 'intro';
  }

  /** Zeroes the distance tally and re-anchors the horizontal-travel tracker to the
   *  aircraft's current position, so the next frame's delta isn't measured from stale
   *  (or origin) coordinates -- matters most for takeOff(), which deliberately doesn't
   *  reset the aircraft's transform. */
  _resetDistance() {
    this.distance = 0;
    this._prevDistancePos.set(this.aircraft.position.x, this.aircraft.position.z);
  }

  _onResize() {
    const width = this.container.clientWidth || window.innerWidth;
    const height = this.container.clientHeight || window.innerHeight;
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
    this.postfx.setSize(width, height);
  }

  _onVisibility() {
    if (document.hidden) this.pause();
    else this.resume();
  }

  _onBlur() {
    this.pause();
  }

  _onFocus() {
    this.resume();
  }

  _tick(now) {
    if (!this._running) return;
    const dt = Math.min((now - this._lastTime) / 1000, this.config.flight.dtClamp);
    this._lastTime = now;

    this._update(dt);
    this.postfx.render();

    this._rafId = requestAnimationFrame(this._tick);
  }

  _update(dt) {
    if (this.state === 'paused') return; // fully frozen: no physics, no camera/world motion

    let control;
    let bankInfluence = this.config.camera.bankInfluence;

    if (this.state === 'intro') {
      if (this.reducedMotion) {
        control = { turn: 0, pitch: 0, boost: false };
        bankInfluence = this.config.reducedMotion.cameraBankInfluence;
      } else {
        control = this._autopilotControl();
      }
      this.aircraft.update(dt, control, { skipCrash: true });
      this.ringCourse.update(this.aircraft.position); // keeps the course ahead of the autopilot
    } else if (this.state === 'playing') {
      control = this.input.get();
      const crashed = this.aircraft.update(dt, control);
      this.ringCourse.update(this.aircraft.position);
      this.flightTime += dt;
      // Horizontal-only (ignores altitude change) running total of ground covered this
      // run -- its own independent stat, never fed into score.
      const dx = this.aircraft.position.x - this._prevDistancePos.x;
      const dz = this.aircraft.position.z - this._prevDistancePos.y;
      this.distance += Math.hypot(dx, dz);
      this._prevDistancePos.set(this.aircraft.position.x, this.aircraft.position.z);
      if (crashed) {
        this.state = 'crashBeat';
        this._crashBeatElapsed = 0;
        this._skipCrashBeat = false;
        this._pendingCrashResult = {
          score: this.ringCourse.score,
          rings: this.ringCourse.passed,
          time: this.flightTime,
          bestCombo: this.ringCourse.bestComboRun,
          distance: this.distance,
        };
        this.callbacks.onImpact(); // immediate feedback: crash sound + shake + flash
      }
    } else if (this.state === 'crashBeat') {
      // Aircraft stays frozen (no update() call, same as 'crashed' below) while
      // camera/terrain/water keep animating at a slowed timescale for a short beat, so
      // the hit has a moment to register before the game-over card cuts in. Reduced
      // motion skips the slow-mo (and the CSS shake, handled in gameover.js) entirely by
      // running this beat at full speed and zero duration.
      const slowMo = this.reducedMotion ? 1 : this.config.crash.slowMoTimescale;
      const beatDt = dt * slowMo;
      this.terrain.update(this.aircraft.position.x, this.aircraft.position.z);
      this.water.update(this.aircraft.position.x, this.aircraft.position.z, beatDt);
      this.chaseCamera.update(beatDt, this.aircraft, bankInfluence);
      this.sky.update(this.camera.position);

      // Elapsed in real (unscaled) time, so the beat's on-screen duration always matches
      // config regardless of how slow the slow-mo timescale is.
      this._crashBeatElapsed += dt;
      const duration = this.reducedMotion ? 0 : this.config.crash.slowMoDuration;
      if (this._skipCrashBeat || this._crashBeatElapsed >= duration) {
        this.state = 'crashed';
        this.callbacks.onCrash(this._pendingCrashResult);
        this._pendingCrashResult = null;
      }
      return; // already updated terrain/water/camera/sky above for this frame
    } else {
      // crashed: freeze aircraft, keep camera settled.
    }

    this.terrain.update(this.aircraft.position.x, this.aircraft.position.z);
    this.water.update(this.aircraft.position.x, this.aircraft.position.z, dt);
    this.chaseCamera.update(dt, this.aircraft, bankInfluence);
    this.sky.update(this.camera.position);

    if (this.state === 'playing') {
      const ground = Math.max(terrainHeight(this.aircraft.position.x, this.aircraft.position.z), 0);
      const altitude = Math.max(this.aircraft.position.y - ground, 0);
      this.callbacks.onStats({
        speed: this.aircraft.speed,
        altitude,
        score: this.ringCourse.score,
        rings: this.ringCourse.passed,
        time: this.flightTime,
        distance: this.distance,
        nextRing: this._projectNextRing(),
      });
      this._updateAltitudeDanger(altitude);
    }
  }

  /**
   * Projects the next ring's world position into normalized device coordinates so the
   * UI can draw a reticle lock and an off-screen edge indicator without touching
   * FlightScene's own camera/physics state.
   */
  _projectNextRing() {
    const ring = this.ringCourse.rings[0];
    if (!ring) return null;

    this._projectedVec.copy(ring.center).project(this.camera);
    const distance = this.aircraft.position.distanceTo(ring.center);
    const behindCamera = this._projectedVec.z > 1;
    const onScreen =
      !behindCamera &&
      Math.abs(this._projectedVec.x) <= 1 &&
      Math.abs(this._projectedVec.y) <= 1;

    return {
      ndcX: this._projectedVec.x,
      ndcY: this._projectedVec.y,
      behindCamera,
      visible: onScreen,
      distance,
      hazard: ring.kind === 'red',
      special: ring.kind === 'special',
    };
  }

  _updateAltitudeDanger(altitude) {
    const F = this.config.flight;
    const severity = THREE.MathUtils.clamp(
      1 - (altitude - F.dangerAltitudeCritical) / (F.dangerAltitude - F.dangerAltitudeCritical),
      0,
      1
    );
    if (severity > 0 || this._prevDanger > 0) this.callbacks.onAltitudeDanger(severity);
    this._prevDanger = severity;
  }

  /** Steers toward the nearest upcoming ring instead of flying a fixed pattern. The
   *  immediate next ring is always the target -- red ones get an offset dodge point
   *  instead of their own center (see _redAvoidancePoint) so the demo flight swerves
   *  around them rather than flying straight through. */
  _autopilotControl() {
    const nextRing = this.ringCourse.rings[0];
    if (!nextRing) return { turn: 0, pitch: 0, boost: false };

    const A = this.config.autopilot;
    // Red rings are hazards to dodge, not gates to fly through. Picking a farther, non-red
    // ring as the steering target isn't enough on its own -- consecutive rings sit roughly
    // in a line along the course, so a straight line to the NEXT ring often still passes
    // straight through a red one in between. Aim at a point offset to the side of it
    // instead, so the autopilot actually swerves around it.
    const target = nextRing.kind === 'red' ? this._redAvoidancePoint(nextRing, this._autopilotTarget) : nextRing.center;

    const dx = target.x - this.aircraft.position.x;
    const dz = target.z - this.aircraft.position.z;
    const horizontalDist = Math.max(Math.hypot(dx, dz), 1);

    const desiredHeading = Math.atan2(-dx, -dz);
    const headingError = THREE.MathUtils.euclideanModulo(
      desiredHeading - this.aircraft.heading + Math.PI,
      Math.PI * 2
    ) - Math.PI;
    const turn = THREE.MathUtils.clamp(-headingError * A.headingGain, -1, 1);

    const dy = target.y - this.aircraft.position.y;
    let desiredPitch = THREE.MathUtils.clamp(
      Math.atan2(dy, horizontalDist),
      -this.config.flight.pitchClamp,
      this.config.flight.pitchClamp
    );

    // Terrain/water safety override: instead of comparing the aircraft's predicted
    // altitude against a flat minimum clearance, this compares actual terrain height
    // AHEAD against the GROUND TREND expected between here and the target -- i.e. "is
    // there an unexpected bump/ridge in the way", not "is my altitude low". This sidesteps
    // absolute-altitude reasoning entirely, which matters because desiredPitch above is
    // already correctly aimed at the target's known-safe altitude (every ring guarantees
    // rings.minGroundClearance above ITS OWN local ground -- see RingCourse._spawnNext);
    // the only thing left to guard against is terrain between here and there that the
    // ring's own placement says nothing about.
    //
    // Earlier attempts compared predicted altitude against a threshold instead, extrapolated
    // either from the aircraft's current (possibly transiently steep) pitch, or along a
    // straight line to the target with the required margin relaxed by remaining distance or
    // by proximity to the target. Both produced false pull-ups approaching legitimately low
    // rings near water (the predicted/interpolated altitude naturally drops toward a low
    // target's altitude, which a flat or slowly-relaxing threshold can't distinguish from
    // an actual obstacle) or, once relaxed enough to stop that, went blind to a real ridge
    // sitting near the target (relaxing by proximity-to-target also relaxes right as the
    // lookahead point reaches an obstacle that happens to sit close to the target). Ground
    // TREND, compared against ground SAMPLE, has neither failure mode: a low target sits on
    // correspondingly low, non-bumpy ground, so the trend already tracks it; an obstacle
    // reads as a bump above the trend regardless of how far along the approach it's found.
    // Sampled at several points across the lookahead segment (not just its far end) and
    // reduced to the WORST bump found, not just the one at the tip -- a single sample at a
    // fixed lookahead distance sweeps past an obstacle's summit before the aircraft itself
    // has physically cleared it (the sample point advances at the same rate the aircraft
    // does, always ~lookaheadTime seconds ahead), so the signal would otherwise drop and
    // let the pitch relax back down while still short of the peak. Sampling the whole
    // segment keeps the peak "in view" for the entire time it's ahead of the aircraft, not
    // just the instant the lookahead tip happens to land on it.
    // A second, absolute check rides alongside the trend check at every sample: never let
    // the interpolated altitude come within rings.minGroundClearance of the actual sampled
    // ground, full stop. The trend check's baseline (groundAtAircraft) is read fresh from
    // the aircraft's current position every frame, so once already partway up an obstacle's
    // own flank, a rising trend can partly absorb the climb still ahead and under-react;
    // this hard floor -- the same minimum every ring itself is held to -- backstops that.
    const targetDx = target.x - this.aircraft.position.x;
    const targetDy = target.y - this.aircraft.position.y;
    const targetDz = target.z - this.aircraft.position.z;
    const targetDist = Math.max(Math.hypot(targetDx, targetDz), 1);
    const lookDist = Math.min(this.aircraft.speed * A.lookaheadTime, targetDist);
    const groundAtAircraft = Math.max(terrainHeight(this.aircraft.position.x, this.aircraft.position.z), 0);
    const groundAtTarget = Math.max(terrainHeight(target.x, target.z), 0);
    const minGroundClearance = this.config.rings.minGroundClearance;

    let urgency = 0;
    for (let s = 1; s <= A.lookaheadSamples; s++) {
      const sampleDist = (lookDist * s) / A.lookaheadSamples;
      const st = sampleDist / targetDist;
      const sampleX = this.aircraft.position.x + targetDx * st;
      const sampleZ = this.aircraft.position.z + targetDz * st;
      const groundAtSample = Math.max(terrainHeight(sampleX, sampleZ), 0);

      const expectedGroundTrend = THREE.MathUtils.lerp(groundAtAircraft, groundAtTarget, st);
      const bumpUrgency = THREE.MathUtils.clamp((groundAtSample - expectedGroundTrend) / A.minClearance, 0, 1);

      const expectedY = this.aircraft.position.y + targetDy * st;
      const floorClearance = expectedY - groundAtSample;
      const floorUrgency = THREE.MathUtils.clamp(1 - floorClearance / minGroundClearance, 0, 1);

      urgency = Math.max(urgency, bumpUrgency, floorUrgency);
    }

    if (urgency > 0) {
      desiredPitch = THREE.MathUtils.lerp(desiredPitch, this.config.flight.pitchClamp, urgency);
    }

    const pitch = THREE.MathUtils.clamp((desiredPitch - this.aircraft.pitch) * A.pitchGain, -1, 1);

    return { turn, pitch, boost: false };
  }

  /** Writes into `out` a point offset to the side of a red ring's center -- perpendicular
   *  to the ring's own through-axis, in the horizontal plane -- and returns it. The side is
   *  picked toward wherever the aircraft already is relative to the ring, so the dodge
   *  continues whatever lateral drift it already has instead of correcting across to the
   *  opposite side first. */
  _redAvoidancePoint(ring, out) {
    const lateral = this._autopilotLateral.crossVectors(ring.axis, WORLD_UP).normalize();
    const toAircraftX = this.aircraft.position.x - ring.center.x;
    const toAircraftZ = this.aircraft.position.z - ring.center.z;
    const side = Math.sign(toAircraftX * lateral.x + toAircraftZ * lateral.z) || 1;
    const offset = this.config.rings.radius * this.config.autopilot.redAvoidMargin * side;

    return out.set(ring.center.x + lateral.x * offset, ring.center.y, ring.center.z + lateral.z * offset);
  }

  dispose() {
    this.pause();
    window.removeEventListener('resize', this._onResize);
    document.removeEventListener('visibilitychange', this._onVisibility);
    window.removeEventListener('blur', this._onBlur);
    window.removeEventListener('focus', this._onFocus);
    window.removeEventListener('pointerdown', this._onCrashBeatSkip);
    window.removeEventListener('keydown', this._onCrashBeatSkip);

    this.input.dispose();
    this.envLighting.dispose();
    this.sky.dispose();
    this.water.dispose();
    this.terrain.dispose();
    if (this.terrainTextures) {
      for (const set of [this.terrainTextures.grass, this.terrainTextures.rock]) {
        set.map.dispose();
        set.normalMap.dispose();
        set.armMap.dispose();
      }
    }
    this.aircraft.dispose();
    this.ringCourse.dispose();
    this.postfx.dispose();

    this.renderer.dispose();
    if (this.renderer.domElement.parentElement === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
