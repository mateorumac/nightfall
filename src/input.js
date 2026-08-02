import { CONFIG } from './config.js';

const TURN_KEYS = { ArrowLeft: -1, ArrowRight: 1, KeyA: -1, KeyD: 1 };
const PITCH_KEYS = { ArrowUp: 1, ArrowDown: -1, KeyW: 1, KeyS: -1 };
const PREVENT_DEFAULT_CODES = new Set([
  'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'ShiftLeft',
]);

export class InputController {
  constructor(element) {
    this.element = element;
    this._keys = new Set();
    this._boost = false;

    this._touchActive = false;
    this._touchTurn = 0;
    this._touchPitch = 0;
    this._touchStart = { x: 0, y: 0 };

    this._onKeyDown = (e) => {
      if (PREVENT_DEFAULT_CODES.has(e.code)) e.preventDefault();
      this._keys.add(e.code);
      if (e.code === 'ShiftLeft') this._boost = true;
    };
    this._onKeyUp = (e) => {
      if (PREVENT_DEFAULT_CODES.has(e.code)) e.preventDefault();
      this._keys.delete(e.code);
      if (e.code === 'ShiftLeft') this._boost = false;
    };

    this._onPointerDown = (e) => {
      this._touchActive = true;
      this._touchStart.x = e.clientX;
      this._touchStart.y = e.clientY;
      this._touchTurn = 0;
      this._touchPitch = 0;
      this.element.setPointerCapture?.(e.pointerId);
    };
    this._onPointerMove = (e) => {
      if (!this._touchActive) return;
      const rect = this.element.getBoundingClientRect();
      const dx = (e.clientX - this._touchStart.x) / (rect.width * 0.5);
      const dy = (e.clientY - this._touchStart.y) / (rect.height * 0.5);
      const s = CONFIG.input.touchSensitivity;
      this._touchTurn = clamp(dx * s, -1, 1);
      this._touchPitch = clamp(-dy * s, -1, 1);
    };
    this._endTouch = () => {
      this._touchActive = false;
      this._touchTurn = 0;
      this._touchPitch = 0;
    };

    window.addEventListener('keydown', this._onKeyDown);
    window.addEventListener('keyup', this._onKeyUp);
    this.element.addEventListener('pointerdown', this._onPointerDown);
    this.element.addEventListener('pointermove', this._onPointerMove);
    this.element.addEventListener('pointerup', this._endTouch);
    this.element.addEventListener('pointercancel', this._endTouch);
    this.element.addEventListener('pointerleave', this._endTouch);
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
    return { turn, pitch, boost: this._boost };
  }

  reset() {
    this._keys.clear();
    this._boost = false;
    this._endTouch();
  }

  dispose() {
    window.removeEventListener('keydown', this._onKeyDown);
    window.removeEventListener('keyup', this._onKeyUp);
    this.element.removeEventListener('pointerdown', this._onPointerDown);
    this.element.removeEventListener('pointermove', this._onPointerMove);
    this.element.removeEventListener('pointerup', this._endTouch);
    this.element.removeEventListener('pointercancel', this._endTouch);
    this.element.removeEventListener('pointerleave', this._endTouch);
  }
}

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}
