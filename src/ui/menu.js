import { getBestScore } from './bestScore.js';

export class Menu {
  constructor(sound) {
    this.sound = sound;
    this.intro = document.getElementById('intro');
    this.startBtn = document.getElementById('start-btn');
    this.bestScoreEl = document.getElementById('best-score');
    this.bestScoreValueEl = document.getElementById('best-score-value');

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
