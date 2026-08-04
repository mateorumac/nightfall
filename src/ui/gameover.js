import { formatTime, formatDistance } from './format.js';
import { submitScore } from './bestScore.js';
import { getBestCombo, submitCombo } from './bestCombo.js';
import { getBestDistance, submitDistance } from './bestDistance.js';
import { multiplierForCombo } from '../comboMath.js';
import { CONFIG } from '../config.js';

export class GameOver {
  constructor(sound) {
    this.sound = sound;
    this.crash = document.getElementById('crash');
    this.shakeRig = document.getElementById('shake-rig');
    this.flashEl = document.getElementById('crash-flash');
    this.retryBtn = document.getElementById('retry-btn');
    this.menuBtn = document.getElementById('menu-btn');
    this.scoreEl = document.getElementById('crash-score');
    this.timeEl = document.getElementById('crash-time');
    this.distanceEl = document.getElementById('crash-distance');
    this.newBestEl = document.getElementById('new-best');
    this.bestComboEl = document.getElementById('crash-best-combo');
    this.bestComboValueEl = document.getElementById('crash-best-combo-value');
    this.bestDistanceEl = document.getElementById('crash-best-distance');
    this.bestDistanceValueEl = document.getElementById('crash-best-distance-value');

    this.retryBtn.addEventListener('mouseenter', () => this.sound?.playHover());
    this.menuBtn.addEventListener('mouseenter', () => this.sound?.playHover());
  }

  onRetry(handler) {
    this._retryHandler = () => {
      this.sound?.playConfirm();
      handler();
    };
    this.retryBtn.addEventListener('click', this._retryHandler);
  }

  onMenu(handler) {
    this._menuHandler = () => {
      this.sound?.playConfirm();
      handler();
    };
    this.menuBtn.addEventListener('click', this._menuHandler);
  }

  /** Fires the instant impact feedback (sound + screen-shake + flash) the moment a crash
   *  is detected -- before the game-over card itself appears. Split from show() so
   *  FlightScene can play this immediately and only reveal the card once its post-impact
   *  slow-mo beat has finished (or been skipped), instead of everything snapping in on
   *  the same frame as the hit. */
  impact() {
    this.sound?.playCrash();
    this.sound?.stopAmbient();
    this.sound?.duckMusic();

    if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      this.shakeRig.classList.remove('shaking');
      void this.shakeRig.offsetWidth;
      this.shakeRig.classList.add('shaking');

      this.flashEl.hidden = false;
      this.flashEl.classList.remove('flashing');
      void this.flashEl.offsetWidth;
      this.flashEl.classList.add('flashing');
    }
  }

  /** Reveals the populated game-over card, fading in over the now-settled scene rather
   *  than cutting in instantly -- called once FlightScene's post-impact beat (see
   *  impact() above) has finished. */
  show({ score, time, bestCombo = 0, distance = 0 }) {
    this.scoreEl.textContent = String(score);
    this.timeEl.textContent = formatTime(time);
    this.distanceEl.textContent = formatDistance(distance, CONFIG.distance);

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

    submitDistance(distance);
    const persistedBestDistance = getBestDistance();
    if (persistedBestDistance > 0) {
      this.bestDistanceValueEl.textContent = formatDistance(persistedBestDistance, CONFIG.distance);
      this.bestDistanceEl.hidden = false;
    } else {
      this.bestDistanceEl.hidden = true;
    }

    this.crash.hidden = false;
    this.crash.classList.remove('leaving');

    // Fade in from transparent instead of snapping straight to opaque: start at opacity 0
    // (crash-entering), force a reflow, then remove it so .screen's existing opacity
    // transition animates it up to 1 -- the same before/reflow/after trick already used
    // for the shake/flash classes above.
    this.crash.classList.add('crash-entering');
    void this.crash.offsetWidth;
    this.crash.classList.remove('crash-entering');
  }

  hide() {
    this.crash.hidden = true;
  }

  dispose() {
    if (this._retryHandler) this.retryBtn.removeEventListener('click', this._retryHandler);
    if (this._menuHandler) this.menuBtn.removeEventListener('click', this._menuHandler);
  }
}
