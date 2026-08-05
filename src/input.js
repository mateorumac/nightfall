import { CONFIG } from './config.js';

const TURN_KEYS = { ArrowLeft: -1, ArrowRight: 1, KeyA: -1, KeyD: 1 };
const PITCH_KEYS = { ArrowUp: 1, ArrowDown: -1, KeyW: 1, KeyS: -1 };
const PREVENT_DEFAULT_CODES = new Set([
  'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'ShiftLeft',
]);

export class InputController {
  // `boostElement` is an optional on-screen button (shown on touch devices)
  // that boosts while held, mirroring the ShiftLeft key.
  constructor(element, boostElement = null) {
    this.element = element;
    this.boostElement = boostElement;
    this._keys = new Set();
    this._keyBoost = false;
    this._buttonBoost = false;
    this._touchBoost = false;

    // Only the first finger to touch the canvas drives steering. Any
    // additional finger on the canvas is treated as a boost gesture, so
    // steering and boosting can happen with two fingers at once.
    this._steerPointerId = null;
    this._touchTurn = 0;
    this._touchPitch = 0;
    this._touchStart = { x: 0, y: 0 };

    this._onKeyDown = (e) => {
      if (PREVENT_DEFAULT_CODES.has(e.code)) e.preventDefault();
      this._keys.add(e.code);
      if (e.code === 'ShiftLeft') this._keyBoost = true;
    };
    this._onKeyUp = (e) => {
      if (PREVENT_DEFAULT_CODES.has(e.code)) e.preventDefault();
      this._keys.delete(e.code);
      if (e.code === 'ShiftLeft') this._keyBoost = false;
    };

    this._onPointerDown = (e) => {
      if (this._steerPointerId === null) {
        this._steerPointerId = e.pointerId;
        this._touchStart.x = e.clientX;
        this._touchStart.y = e.clientY;
        this._touchTurn = 0;
        this._touchPitch = 0;
      } else if (e.pointerId !== this._steerPointerId) {
        this._touchBoost = true;
      }
      this.element.setPointerCapture?.(e.pointerId);
    };
    this._onPointerMove = (e) => {
      if (e.pointerId !== this._steerPointerId) return;
      const rect = this.element.getBoundingClientRect();
      const dx = (e.clientX - this._touchStart.x) / (rect.width * 0.5);
      const dy = (e.clientY - this._touchStart.y) / (rect.height * 0.5);
      const s = CONFIG.input.touchSensitivity;
      this._touchTurn = clamp(dx * s, -1, 1);
      this._touchPitch = clamp(-dy * s, -1, 1);
    };
    this._endTouch = (e) => {
      if (e.pointerId === this._steerPointerId) {
        this._steerPointerId = null;
        this._touchTurn = 0;
        this._touchPitch = 0;
      } else {
        this._touchBoost = false;
      }
    };

    this._onBoostBtnDown = (e) => {
      e.preventDefault();
      this._buttonBoost = true;
      this.boostElement.classList.add('active');
      this.boostElement.setPointerCapture?.(e.pointerId);
    };
    this._endBoostBtn = () => {
      this._buttonBoost = false;
      this.boostElement.classList.remove('active');
    };

    window.addEventListener('keydown', this._onKeyDown);
    window.addEventListener('keyup', this._onKeyUp);
    this.element.addEventListener('pointerdown', this._onPointerDown);
    this.element.addEventListener('pointermove', this._onPointerMove);
    this.element.addEventListener('pointerup', this._endTouch);
    this.element.addEventListener('pointercancel', this._endTouch);
    this.element.addEventListener('pointerleave', this._endTouch);

    if (this.boostElement) {
      this.boostElement.addEventListener('pointerdown', this._onBoostBtnDown);
      this.boostElement.addEventListener('pointerup', this._endBoostBtn);
      this.boostElement.addEventListener('pointercancel', this._endBoostBtn);
      this.boostElement.addEventListener('pointerleave', this._endBoostBtn);
    }
  }

  get() {
    let turn = 0;
    let pitch = 0;
    for (const code of this._keys) {
      if (code in TURN_KEYS) turn += TURN_KEYS[code];
      if (code in PITCH_KEYS) pitch += PITCH_KEYS[code];
    }
    turn = clamp(turn * CONFIG.input.keyboardTurnRate + this._touchTurn, -1, 1);
    pitch = clamp(pitch * CONFIG.input.keyboardPitchRate + this._touchPitch, -1, 1);
    const boost = this._keyBoost || this._buttonBoost || this._touchBoost;
    return { turn, pitch, boost };
  }

  reset() {
    this._keys.clear();
    this._keyBoost = false;
    this._buttonBoost = false;
    this._touchBoost = false;
    this._steerPointerId = null;
    this._touchTurn = 0;
    this._touchPitch = 0;
    this.boostElement?.classList.remove('active');
  }

  dispose() {
    window.removeEventListener('keydown', this._onKeyDown);
    window.removeEventListener('keyup', this._onKeyUp);
    this.element.removeEventListener('pointerdown', this._onPointerDown);
    this.element.removeEventListener('pointermove', this._onPointerMove);
    this.element.removeEventListener('pointerup', this._endTouch);
    this.element.removeEventListener('pointercancel', this._endTouch);
    this.element.removeEventListener('pointerleave', this._endTouch);

    if (this.boostElement) {
      this.boostElement.removeEventListener('pointerdown', this._onBoostBtnDown);
      this.boostElement.removeEventListener('pointerup', this._endBoostBtn);
      this.boostElement.removeEventListener('pointercancel', this._endBoostBtn);
      this.boostElement.removeEventListener('pointerleave', this._endBoostBtn);
    }
  }
}

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}
