const MUTE_KEY = 'nightfall.muted';

/**
 * Tiny WebAudio synth for UI/game SFX. No asset files: everything is oscillators +
 * gain envelopes so the sound layer has zero bundle weight and is easy to swap for
 * real audio files later (only this module would need to change).
 */
export class SoundEngine {
  constructor() {
    this.ctx = null;
    this.muted = localStorage.getItem(MUTE_KEY) === 'true';
    this._ambientNodes = null;
  }

  _ensureContext() {
    if (this.ctx) return this.ctx;
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return null;
    this.ctx = new Ctx();
    return this.ctx;
  }

  /** Must be called from a user gesture (e.g. the Take Off click) to unlock audio. */
  unlock() {
    const ctx = this._ensureContext();
    if (ctx && ctx.state === 'suspended') ctx.resume();
  }

  setMuted(muted) {
    this.muted = muted;
    localStorage.setItem(MUTE_KEY, String(muted));
    if (muted) this.stopAmbient();
  }

  toggleMuted() {
    this.setMuted(!this.muted);
    return this.muted;
  }

  _tone({ freq, duration, type = 'sine', gain = 0.14, freqEnd, delay = 0 }) {
    if (this.muted) return;
    const ctx = this._ensureContext();
    if (!ctx) return;

    const osc = ctx.createOscillator();
    const gainNode = ctx.createGain();
    osc.type = type;
    const start = ctx.currentTime + delay;
    osc.frequency.setValueAtTime(freq, start);
    if (freqEnd) osc.frequency.exponentialRampToValueAtTime(Math.max(freqEnd, 1), start + duration);

    gainNode.gain.setValueAtTime(0, start);
    gainNode.gain.linearRampToValueAtTime(gain, start + Math.min(0.015, duration * 0.3));
    gainNode.gain.exponentialRampToValueAtTime(0.001, start + duration);

    osc.connect(gainNode).connect(ctx.destination);
    osc.start(start);
    osc.stop(start + duration + 0.02);
  }

  _noise({ duration, gain = 0.2, delay = 0, filterFreq = 1200 }) {
    if (this.muted) return;
    const ctx = this._ensureContext();
    if (!ctx) return;

    const bufferSize = Math.floor(ctx.sampleRate * duration);
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) data[i] = Math.random() * 2 - 1;

    const src = ctx.createBufferSource();
    src.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = filterFreq;

    const gainNode = ctx.createGain();
    const start = ctx.currentTime + delay;
    gainNode.gain.setValueAtTime(gain, start);
    gainNode.gain.exponentialRampToValueAtTime(0.001, start + duration);

    src.connect(filter).connect(gainNode).connect(ctx.destination);
    src.start(start);
  }

  playHover() {
    this._tone({ freq: 720, duration: 0.06, type: 'triangle', gain: 0.05 });
  }

  playConfirm() {
    this._tone({ freq: 220, freqEnd: 660, duration: 0.32, type: 'sawtooth', gain: 0.1 });
    this._noise({ duration: 0.28, gain: 0.06, filterFreq: 2200 });
  }

  /** tier: current multiplier (1..CONFIG.combo.maxMultiplier). Pitch rises with the
   *  combo so a hot streak audibly feels hot. */
  playRingPass(tier = 1) {
    const pitchScale = 1 + (Math.max(1, tier) - 1) * 0.12;
    this._tone({ freq: 880 * pitchScale, duration: 0.14, type: 'sine', gain: 0.12 });
    this._tone({ freq: 1320 * pitchScale, duration: 0.18, type: 'sine', gain: 0.08, delay: 0.03 });
  }

  playMiss() {
    this._tone({ freq: 220, freqEnd: 140, duration: 0.16, type: 'square', gain: 0.06 });
  }

  /** Short, non-harsh downward tone for losing a combo streak -- distinct from playMiss
   *  (a missed ring), since a break can also come from a red ring later. */
  playComboBreak() {
    this._tone({ freq: 340, freqEnd: 160, duration: 0.22, type: 'triangle', gain: 0.08 });
  }

  /** Harsh, distinct warning SFX for flying through a red hazard ring -- deliberately
   *  more abrasive than playMiss()/playComboBreak() so a hazard hit reads as
   *  unambiguously bad, even though no score is lost. */
  playRedRingHit() {
    this._noise({ duration: 0.22, gain: 0.22, filterFreq: 900 });
    this._tone({ freq: 180, freqEnd: 70, duration: 0.28, type: 'square', gain: 0.16 });
  }

  /** Light celebratory chime for a ring-count or distance milestone -- a quick two-note
   *  rise, deliberately smaller than playNewBest() so a genuine new best still stands out. */
  playMilestone() {
    this._tone({ freq: 660, duration: 0.12, type: 'triangle', gain: 0.1 });
    this._tone({ freq: 990, duration: 0.16, type: 'triangle', gain: 0.09, delay: 0.09 });
  }

  /** Bigger, more triumphant three-note ascending arpeggio for beating a stored best
   *  (score/combo/distance) mid-run -- distinct from the lighter playMilestone(). */
  playNewBest() {
    this._tone({ freq: 660, duration: 0.1, type: 'sine', gain: 0.12 });
    this._tone({ freq: 880, duration: 0.12, type: 'sine', gain: 0.12, delay: 0.08 });
    this._tone({ freq: 1320, duration: 0.22, type: 'sine', gain: 0.13, delay: 0.16 });
  }

  playCrash() {
    this._noise({ duration: 0.5, gain: 0.28, filterFreq: 400 });
    this._tone({ freq: 110, freqEnd: 40, duration: 0.6, type: 'sawtooth', gain: 0.16 });
  }

  startAmbient() {
    if (this.muted || this._ambientNodes) return;
    const ctx = this._ensureContext();
    if (!ctx) return;

    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    osc1.type = 'sine';
    osc2.type = 'sine';
    osc1.frequency.value = 55;
    osc2.frequency.value = 82.4;

    const gainNode = ctx.createGain();
    gainNode.gain.setValueAtTime(0, ctx.currentTime);
    gainNode.gain.linearRampToValueAtTime(0.025, ctx.currentTime + 1.5);

    osc1.connect(gainNode);
    osc2.connect(gainNode);
    gainNode.connect(ctx.destination);
    osc1.start();
    osc2.start();

    this._ambientNodes = { osc1, osc2, gainNode };
  }

  stopAmbient() {
    if (!this._ambientNodes) return;
    const { osc1, osc2, gainNode } = this._ambientNodes;
    const ctx = this.ctx;
    if (ctx) {
      const now = ctx.currentTime;
      gainNode.gain.cancelScheduledValues(now);
      gainNode.gain.setValueAtTime(gainNode.gain.value, now);
      gainNode.gain.linearRampToValueAtTime(0, now + 0.4);
      osc1.stop(now + 0.45);
      osc2.stop(now + 0.45);
    }
    this._ambientNodes = null;
  }
}
