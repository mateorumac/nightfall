import { getBestScore } from './bestScore.js';
import { getBestCombo } from './bestCombo.js';
import { getBestDistance } from './bestDistance.js';
import { formatDistance } from './format.js';
import { CONFIG } from '../config.js';

export class Menu {
  constructor(sound) {
    this.sound = sound;
    this.intro = document.getElementById('intro');
    this.startBtn = document.getElementById('start-btn');
    this.bestScoreEl = document.getElementById('best-score');
    this.bestScoreValueEl = document.getElementById('best-score-value');
    this.bestComboEl = document.getElementById('best-combo');
    this.bestComboValueEl = document.getElementById('best-combo-value');
    this.bestDistanceEl = document.getElementById('best-distance');
    this.bestDistanceValueEl = document.getElementById('best-distance-value');

    this.startBtn.addEventListener('mouseenter', () => this.sound?.playHover());
  }

  onStart(handler) {
    this._startHandler = () => {
      this.sound?.unlock();
      this.sound?.playConfirm();
      handler();
    };
    this.startBtn.addEventListener('click', this._startHandler);
  }

  show() {
    const best = getBestScore();
    if (best > 0) {
      this.bestScoreValueEl.textContent = best.toString();
      this.bestScoreEl.hidden = false;
    } else {
      this.bestScoreEl.hidden = true;
    }

    const bestCombo = getBestCombo();
    if (bestCombo.streak > 0) {
      this.bestComboValueEl.textContent = `x${bestCombo.multiplier} · ${bestCombo.streak}`;
      this.bestComboEl.hidden = false;
    } else {
      this.bestComboEl.hidden = true;
    }

    const bestDistance = getBestDistance();
    if (bestDistance > 0) {
      this.bestDistanceValueEl.textContent = formatDistance(bestDistance, CONFIG.distance);
      this.bestDistanceEl.hidden = false;
    } else {
      this.bestDistanceEl.hidden = true;
    }

    this.intro.hidden = false;
    this.intro.classList.remove('leaving');
  }

  hide() {
    this.intro.hidden = true;
  }

  dispose() {
    if (this._startHandler) this.startBtn.removeEventListener('click', this._startHandler);
  }
}
