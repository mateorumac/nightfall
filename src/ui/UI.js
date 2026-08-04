import { SoundEngine } from './sound.js';
import { Hud } from './hud.js';
import { Menu } from './menu.js';
import { GameOver } from './gameover.js';
import { Pause } from './pause.js';
import { CONFIG } from '../config.js';
import { MilestoneTracker } from '../milestones.js';
import { getBestScore } from './bestScore.js';
import { getBestCombo } from './bestCombo.js';
import { getBestDistance } from './bestDistance.js';

export class UI {
  constructor() {
    this.sound = new SoundEngine();
    this.hud = new Hud(this.sound);
    this.menu = new Menu(this.sound);
    this.gameOver = new GameOver(this.sound);
    this.pauseScreen = new Pause(this.sound);

    // Ring-count/distance thresholds and mid-run "new best" callouts. Owned here (not
    // FlightScene, which stays framework/UI-agnostic) since checking a new best needs
    // the localStorage-backed best* values this layer already touches.
    this.milestones = new MilestoneTracker(CONFIG);
    this._bestAtRunStart = { score: 0, combo: 0, distance: 0 };
    /** Assignable hook for future features, e.g. milestoneReached('rings', 50). */
    this.onMilestoneReached = null;

    this._setupMuteToggle();
    this._setupAudioUnlock();
  }

  onStart(handler) {
    this.menu.onStart(handler);
  }

  onRetry(handler) {
    this.gameOver.onRetry(handler);
  }

  onMenu(handler) {
    this.gameOver.onMenu(handler);
  }

  onPauseResume(handler) {
    this.pauseScreen.onResume(handler);
  }

  onPauseMenu(handler) {
    this.pauseScreen.onMenu(handler);
  }

  showFlying() {
    this.menu.hide();
    this.gameOver.hide();
    this.hud.reset();
    this.hud.show();
    this.sound.startAmbient();

    this.milestones.reset();
    this._bestAtRunStart = {
      score: getBestScore(),
      combo: getBestCombo().streak,
      distance: getBestDistance(),
    };
  }

  /** Fires the instant crash feedback (sound/shake/flash) -- called the moment impact is
   *  detected, before the game-over card itself (see showCrash()) appears. */
  impactCrash() {
    this.hud.hide();
    this.gameOver.impact();
  }

  showCrash(result) {
    this.gameOver.show(result);
  }

  showIntro() {
    this.hud.hide();
    this.gameOver.hide();
    this.menu.show();
    this.sound.stopAmbient();
  }

  showPause() {
    this.hud.hide();
    this.pauseScreen.show();
  }

  /** Back to flying from a pause — unlike showFlying(), leaves score/time as they were. */
  hidePauseToFlying() {
    this.pauseScreen.hide();
    this.hud.show();
  }

  hidePauseToMenu() {
    this.pauseScreen.hide();
    this.showIntro();
  }

  updateStats(stats) {
    this.hud.updateStats(stats);

    for (const threshold of this.milestones.checkDistance(stats.distance)) {
      this._fireMilestone('distance', threshold, `${threshold / 1000} KM`);
    }
    if (this.milestones.checkNewBest('distance', stats.distance, this._bestAtRunStart.distance)) {
      this._fireMilestone('newBestDistance', stats.distance, 'NEW BEST!', 'newBest');
    }
  }

  ringPass(score, points, passed) {
    this.hud.ringPass(points);

    for (const threshold of this.milestones.checkRings(passed)) {
      this._fireMilestone('rings', threshold, `${threshold} RINGS`);
    }
    if (this.milestones.checkNewBest('score', score, this._bestAtRunStart.score)) {
      this._fireMilestone('newBestScore', score, 'NEW BEST!', 'newBest');
    }
  }

  comboIncrement(payload) {
    this.hud.comboIncrement(payload);

    if (this.milestones.checkNewBest('combo', payload.combo, this._bestAtRunStart.combo)) {
      this._fireMilestone('newBestCombo', payload.combo, 'NEW BEST!', 'newBest');
    }
  }

  /** Queues the on-screen toast + plays the matching sound, then reports through the
   *  public hook. `variant` is 'newBest' for a distinct, brighter callout, else default. */
  _fireMilestone(type, value, text, variant = 'default') {
    this.hud.showMilestoneToast(text, variant);
    if (variant === 'newBest') {
      this.sound.playNewBest();
    } else {
      this.sound.playMilestone();
    }
    this.onMilestoneReached?.(type, value);
  }

  comboBreak(payload) {
    this.hud.comboBreak(payload?.reason);

    if (payload?.reason === 'redRing' && payload.brokenCombo > 0) {
      this.hud.showMilestoneToast('COMBO RESET', 'hazard');
    }
  }

  miss() {
    this.hud.miss();
  }

  /** payload ({ position }) is currently unused here beyond triggering feedback --
   *  kept on the signature since RingCourse already emits it, for future features
   *  (e.g. a world-space effect at the hit location) to consume without re-plumbing. */
  redRingHit(payload) {
    this.hud.redRingHit();
  }

  altitudeDanger(severity) {
    this.hud.altitudeDanger(severity);
  }

  _setupMuteToggle() {
    const btn = document.getElementById('mute-toggle');
    const sync = () => {
      btn.setAttribute('aria-pressed', String(this.sound.muted));
      btn.setAttribute('aria-label', this.sound.muted ? 'Unmute sound' : 'Mute sound');
    };
    sync();
    this._muteHandler = () => {
      this.sound.toggleMuted();
      sync();
    };
    btn.addEventListener('click', this._muteHandler);
    this._muteBtn = btn;
  }

  /**
   * Browsers only let a page start producing audio after a genuine user gesture
   * (click/keydown/touchstart) — hovering doesn't qualify, so a hover sound before
   * that first gesture is silently dropped no matter what we do. Unlocking on the
   * first gesture ANYWHERE on the page (not just the Take Off click) means every
   * hover after that first click/tap/keypress works, instead of only after Take Off.
   */
  _setupAudioUnlock() {
    const unlock = () => {
      this.sound.unlock();
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
    window.addEventListener('pointerdown', unlock, { once: true });
    window.addEventListener('keydown', unlock, { once: true });
  }

  dispose() {
    this.menu.dispose();
    this.gameOver.dispose();
    this.pauseScreen.dispose();
    if (this._muteHandler) this._muteBtn.removeEventListener('click', this._muteHandler);
  }
}
