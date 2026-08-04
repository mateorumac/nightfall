import { formatTime, formatDistance } from './format.js';
import { CONFIG } from '../config.js';

const SPEED_MAX = 130;
const ALTITUDE_GAUGE_MAX = 260;
const LOCK_RADIUS = 0.14; // NDC distance under which the reticle "locks" onto the next ring
const EDGE_MARGIN = 48; // px kept clear at the frame edge for the off-screen chevron
const MILESTONE_TOAST_HOLD_MS = 1400; // matches the milestone-toast-pop CSS animation duration

function clampToEdge(dirX, dirY, halfW, halfH) {
  if (dirX === 0 && dirY === 0) return { x: halfW, y: 0 };
  const scaleX = dirX !== 0 ? halfW / Math.abs(dirX) : Infinity;
  const scaleY = dirY !== 0 ? halfH / Math.abs(dirY) : Infinity;
  const scale = Math.min(scaleX, scaleY);
  return { x: dirX * scale, y: dirY * scale };
}

export class Hud {
  constructor(sound) {
    this.sound = sound;

    this.hud = document.getElementById('hud');
    this.reticle = document.getElementById('reticle');
    this.ringIndicator = document.getElementById('ring-indicator');
    this.ringDistanceEl = document.getElementById('ring-distance');
    this.dangerVignette = document.getElementById('danger-vignette');
    this.dangerWarning = document.getElementById('danger-warning');
    this.redRingFlash = document.getElementById('redring-flash');
    this.specialFlash = document.getElementById('special-flash');
    this.shieldFlash = document.getElementById('shield-flash');
    this.comboShieldEl = document.getElementById('combo-shield');
    this.shieldCountEl = document.getElementById('shield-count');

    this.speedEl = document.getElementById('hud-speed');
    this.speedFillEl = document.getElementById('hud-speed-fill');
    this.altitudeEl = document.getElementById('hud-altitude');
    this.altitudeFillEl = document.getElementById('hud-altitude-fill');
    this.scoreEl = document.getElementById('hud-score');
    this.scoreStatEl = document.getElementById('stat-score');
    this.timeEl = document.getElementById('hud-time');
    this.distanceEl = document.getElementById('hud-distance');

    this.comboBadge = document.getElementById('combo-badge');
    this.comboMultEl = document.getElementById('combo-mult');
    this.comboStreakEl = document.getElementById('combo-streak');
    this.comboBadge.dataset.placement = CONFIG.combo.hudPlacement === 'reticle' ? 'reticle' : 'score';

    this.milestoneToast = document.getElementById('milestone-toast');
    this.milestoneToastTextEl = document.getElementById('milestone-toast-text');
    this._toastQueue = [];
    this._toastShowing = false;
    this._toastTimeoutId = null;

    this._displayedScore = 0;
    this._scoreTarget = 0;
    this._scoreTweenId = null;
    this._lastRingScreen = null;
    this._locked = false;
  }

  show() {
    this.hud.hidden = false;
    this.reticle.hidden = false;
    this.hud.classList.add('entering');
    window.setTimeout(() => this.hud.classList.remove('entering'), 500);
  }

  hide() {
    this.hud.hidden = true;
    this.reticle.hidden = true;
    this.ringIndicator.hidden = true;
    this.dangerVignette.hidden = true;
    this.dangerWarning.hidden = true;
    this.redRingFlash.hidden = true;
    this.specialFlash.hidden = true;
    this.shieldFlash.hidden = true;
  }

  reset() {
    this._displayedScore = 0;
    this._scoreTarget = 0;
    this.scoreEl.textContent = '0';
    this.timeEl.textContent = '0:00';
    this.distanceEl.textContent = formatDistance(0, CONFIG.distance);
    this._locked = false;
    this.reticle.classList.remove('locked');
    this.reticle.classList.remove('hazard');
    this.reticle.classList.remove('special');
    this.ringIndicator.classList.remove('hazard');
    this.ringIndicator.classList.remove('special');
    this.redRingFlash.classList.remove('flashing');
    this.redRingFlash.hidden = true;
    this.specialFlash.classList.remove('flashing');
    this.specialFlash.hidden = true;
    this.shieldFlash.classList.remove('flashing');
    this.shieldFlash.hidden = true;

    this.comboBadge.classList.remove('visible', 'pop', 'break');
    this.comboBadge.dataset.tier = '0';
    this.comboMultEl.textContent = 'x1';
    this.comboStreakEl.textContent = '0 combo';
    this.comboShieldEl.classList.remove('active', 'saved');
    this.shieldCountEl.textContent = '0';

    this._toastQueue.length = 0;
    this._toastShowing = false;
    if (this._toastTimeoutId) window.clearTimeout(this._toastTimeoutId);
    this._toastTimeoutId = null;
    this.milestoneToast.classList.remove('show', 'new-best', 'hazard');
  }

  updateStats({ speed, altitude, score, time, distance, nextRing }) {
    this.speedEl.textContent = Math.round(speed).toString();
    this.speedFillEl.style.setProperty('--fill', Math.min(speed / SPEED_MAX, 1).toFixed(3));

    this.altitudeEl.textContent = Math.round(altitude).toString();
    this.altitudeFillEl.style.setProperty('--fill', Math.min(altitude / ALTITUDE_GAUGE_MAX, 1).toFixed(3));

    this.timeEl.textContent = formatTime(time);
    this.distanceEl.textContent = formatDistance(distance, CONFIG.distance);

    this._tweenScoreTo(score);
    this._updateReticleAndIndicator(nextRing);
  }

  _tweenScoreTo(target) {
    // updateStats runs every render frame, not just when score changes — only (re)start
    // a tween when the target actually moves, otherwise a mid-tween call would cancel
    // and restart the animation from its own not-yet-caught-up displayed value every
    // frame, which never converges to the real target.
    if (target === this._scoreTarget) return;
    this._scoreTarget = target;
    if (this._scoreTweenId) cancelAnimationFrame(this._scoreTweenId);

    const from = this._displayedScore;
    const start = performance.now();
    const duration = 300;

    const step = (now) => {
      const t = Math.min((now - start) / duration, 1);
      const value = Math.round(from + (target - from) * (1 - Math.pow(1 - t, 3)));
      this.scoreEl.textContent = value.toString();
      this._displayedScore = value;
      if (t < 1) {
        this._scoreTweenId = requestAnimationFrame(step);
      } else {
        this._scoreTweenId = null;
      }
    };
    this._scoreTweenId = requestAnimationFrame(step);
  }

  _updateReticleAndIndicator(nextRing) {
    if (!nextRing) {
      this.ringIndicator.hidden = true;
      this._setLocked(false);
      this.reticle.classList.remove('hazard');
      this.reticle.classList.remove('special');
      this.ringIndicator.classList.remove('hazard');
      this.ringIndicator.classList.remove('special');
      return;
    }

    this.reticle.classList.toggle('hazard', nextRing.hazard);
    this.reticle.classList.toggle('special', nextRing.special);
    this.ringIndicator.classList.toggle('hazard', nextRing.hazard);
    this.ringIndicator.classList.toggle('special', nextRing.special);

    const w = window.innerWidth;
    const h = window.innerHeight;
    const halfW = w / 2;
    const halfH = h / 2;

    if (nextRing.visible) {
      this.ringIndicator.hidden = true;
      this._lastRingScreen = {
        x: halfW + nextRing.ndcX * halfW,
        y: halfH - nextRing.ndcY * halfH,
      };
      const ndcDist = Math.hypot(nextRing.ndcX, nextRing.ndcY);
      this._setLocked(ndcDist < LOCK_RADIUS);
    } else {
      this._setLocked(false);
      let dirX = nextRing.ndcX;
      let dirY = -nextRing.ndcY;
      if (nextRing.behindCamera) {
        dirX = -dirX;
        dirY = -dirY;
      }
      const edge = clampToEdge(dirX, dirY, halfW - EDGE_MARGIN, halfH - EDGE_MARGIN);
      this.ringIndicator.hidden = false;
      this.ringIndicator.style.left = `${halfW + edge.x}px`;
      this.ringIndicator.style.top = `${halfH - edge.y}px`;
      const angleDeg = (Math.atan2(edge.x, edge.y) * 180) / Math.PI;
      this.ringIndicator.querySelector('.chevron').style.setProperty('--chevron-rot', `${180 - angleDeg}deg`);
      this.ringDistanceEl.textContent = `${Math.round(nextRing.distance)}m`;
    }
  }

  _setLocked(locked) {
    if (locked === this._locked) return;
    this._locked = locked;
    this.reticle.classList.toggle('locked', locked);
  }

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

  comboIncrement({ combo, multiplier }) {
    // The badge only starts showing once a streak is actually established (2+
    // consecutive rings) -- a single ring pass shouldn't read as "a combo".
    if (combo >= 2) {
      this.comboBadge.classList.add('visible');
      this.comboBadge.dataset.tier = String(multiplier - 1);
      this.comboMultEl.textContent = `x${multiplier}`;
      this.comboStreakEl.textContent = `${combo} combo`;

      this.comboBadge.classList.remove('pop');
      void this.comboBadge.offsetWidth;
      this.comboBadge.classList.add('pop');
    }

    this.sound?.playRingPass(multiplier);
  }

  comboBreak(reason) {
    // If the streak never reached 2, the badge was never shown (see comboIncrement) --
    // the break flourish's animation briefly forces opacity back to 1, so skip it
    // entirely rather than flashing a badge the player never saw appear.
    const wasVisible = this.comboBadge.classList.contains('visible');

    this.comboBadge.classList.remove('break');
    void this.comboBadge.offsetWidth;
    if (wasVisible) this.comboBadge.classList.add('break');
    // Hide it once lost -- it only reappears once a new streak reaches 2 again (see
    // comboIncrement). The break animation above still plays out over its own 480ms
    // before this transitions the badge to opacity 0.
    this.comboBadge.classList.remove('visible');
    this.comboBadge.dataset.tier = '0';
    this.comboMultEl.textContent = 'x1';
    this.comboStreakEl.textContent = '0 combo';

    // A red-ring hit plays its own dedicated (harsher) sound via redRingHit() -- skip
    // the generic combo-break tone here so the two don't layer on top of each other.
    if (reason !== 'redRing') this.sound?.playComboBreak();
  }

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

  /** Feedback for flying through a special reward ring: a bright chime, a cyan screen
   *  flash distinct from redRingHit's danger-colored one, and (if this hit stacked a
   *  shield rather than banking points -- see RingCourse._hitSpecialRing) updating the
   *  persistent shield indicator on the combo badge to show the current count. */
  specialRingHit({ shields = 0 } = {}) {
    this.sound?.playSpecialRingHit();

    this.specialFlash.hidden = false;
    this.specialFlash.classList.remove('flashing');
    void this.specialFlash.offsetWidth;
    this.specialFlash.classList.add('flashing');

    this.shieldCountEl.textContent = String(shields);
    this.comboShieldEl.classList.toggle('active', shields > 0);
  }

  /** Feedback for a combo shield absorbing a break: a distinct "saved!" sound and flash,
   *  plus a one-shot flourish on the shield indicator -- fired instead of (never alongside)
   *  comboBreak()'s own sound/animation, since RingCourse.breakCombo only ever emits one of
   *  onShieldConsumed/onComboBreak per break. `shields` is the count remaining AFTER this
   *  one was consumed: the indicator settles back to 'active' showing it if any are left,
   *  or turns off entirely if that was the last one. */
  shieldConsumed({ shields = 0 } = {}) {
    this.sound?.playShieldSaved();

    this.shieldFlash.hidden = false;
    this.shieldFlash.classList.remove('flashing');
    void this.shieldFlash.offsetWidth;
    this.shieldFlash.classList.add('flashing');

    this.shieldCountEl.textContent = String(shields);
    this.comboShieldEl.classList.remove('active', 'saved');
    void this.comboShieldEl.offsetWidth;
    this.comboShieldEl.classList.add('saved');
    // A timeout rather than an animationend listener -- the reduced-motion media query
    // strips the .saved animation entirely, which would otherwise never fire the event
    // and leave the indicator stuck visible. 480ms matches shield-saved-pop's duration.
    window.setTimeout(() => {
      this.comboShieldEl.classList.remove('saved');
      if (shields > 0) this.comboShieldEl.classList.add('active');
    }, 480);
  }

  miss() {
    this.scoreStatEl.classList.remove('miss');
    void this.scoreStatEl.offsetWidth;
    this.scoreStatEl.classList.add('miss');
    this.sound?.playMiss();
  }

  /** Queues a brief milestone flourish (ring/distance threshold or a new-best callout).
   *  Shown one at a time -- if one is already on screen, this one waits its turn instead
   *  of stacking or interrupting it. */
  showMilestoneToast(text, variant = 'default') {
    this._toastQueue.push({ text, variant });
    this._drainToastQueue();
  }

  _drainToastQueue() {
    if (this._toastShowing || this._toastQueue.length === 0) return;
    this._toastShowing = true;
    const { text, variant } = this._toastQueue.shift();

    this.milestoneToastTextEl.textContent = text;
    this.milestoneToast.classList.toggle('new-best', variant === 'newBest');
    this.milestoneToast.classList.toggle('hazard', variant === 'hazard');

    this.milestoneToast.classList.remove('show');
    void this.milestoneToast.offsetWidth;
    this.milestoneToast.classList.add('show');

    this._toastTimeoutId = window.setTimeout(() => {
      this.milestoneToast.classList.remove('show');
      this._toastShowing = false;
      this._toastTimeoutId = null;
      this._drainToastQueue();
    }, MILESTONE_TOAST_HOLD_MS);
  }

  altitudeDanger(severity) {
    if (severity <= 0) {
      this.dangerVignette.hidden = true;
      this.dangerWarning.hidden = true;
      return;
    }
    const opacity = Math.min(severity * 0.9, 0.9);
    const speed = 1.6 - severity * 1.1; // seconds; ramps faster as it gets more critical
    this.dangerVignette.style.setProperty('--danger-opacity', opacity.toFixed(2));
    this.dangerVignette.style.setProperty('--danger-speed', `${speed.toFixed(2)}s`);
    this.dangerVignette.hidden = false;

    if (severity > 0.5) {
      const warnOpacity = (severity - 0.5) / 0.5;
      this.dangerWarning.style.setProperty('--danger-opacity', warnOpacity.toFixed(2));
      this.dangerWarning.style.setProperty('--danger-speed', `${speed.toFixed(2)}s`);
      this.dangerWarning.hidden = false;
    } else {
      this.dangerWarning.hidden = true;
    }
  }
}
