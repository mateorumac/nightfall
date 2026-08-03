import { SoundEngine } from './sound.js';
import { Hud } from './hud.js';
import { Menu } from './menu.js';
import { GameOver } from './gameover.js';
import { Pause } from './pause.js';

export class UI {
  constructor() {
    this.sound = new SoundEngine();
    this.hud = new Hud(this.sound);
    this.menu = new Menu(this.sound);
    this.gameOver = new GameOver(this.sound);
    this.pauseScreen = new Pause(this.sound);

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
  }

  showCrash(result) {
    this.hud.hide();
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
  }

  ringPass(points) {
    this.hud.ringPass(points);
  }

  comboIncrement(payload) {
    this.hud.comboIncrement(payload);
  }

  comboBreak(payload) {
    this.hud.comboBreak(payload);
  }

  miss() {
    this.hud.miss();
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
