import { CONFIG } from '../config.js';

const MUTE_KEY = 'nightfall.muted';
const MUSIC_VOLUME_KEY = 'nightfall.musicVolume';
const MUSIC_URL = `${import.meta.env.BASE_URL}audio/bg-music.mp3`;

function loadStoredMusicVolume() {
  const raw = parseFloat(localStorage.getItem(MUSIC_VOLUME_KEY));
  if (Number.isNaN(raw)) return 1;
  return Math.max(0, Math.min(1, raw));
}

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

    // Background music state -- see startMusic()/_queueMusicLoop() below.
    this._musicBuffer = null;
    this._musicBufferPromise = null;
    this._musicMasterGain = null;
    this._musicSources = [];
    this._musicTimer = null;
    this._musicPlaying = false;
    this._musicStarting = false;
    this._musicRequested = false;
    this._musicWasPlaying = false;
    this._musicDucked = false;
    // User-facing preference (0..1), independent of the mute toggle -- scales
    // CONFIG.music.volume/duckVolume rather than replacing them. See setMusicVolume().
    this._musicVolumeScale = loadStoredMusicVolume();

    // Kick off the download/decode immediately so it's ready by the time the first user
    // gesture arrives, without blocking anything else -- fire and forget, fails silently.
    this._loadMusicBuffer();
  }

  _ensureContext() {
    if (this.ctx) return this.ctx;
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return null;
    this.ctx = new Ctx();
    return this.ctx;
  }

  /** Must be called from a user gesture (e.g. the Take Off click, or the first click/
   *  keypress anywhere -- see UI._setupAudioUnlock) to unlock audio and kick off music. */
  unlock() {
    const ctx = this._ensureContext();
    if (ctx && ctx.state === 'suspended') ctx.resume();
    this.startMusic();
  }

  setMuted(muted) {
    this.muted = muted;
    localStorage.setItem(MUTE_KEY, String(muted));
    if (muted) {
      this.stopAmbient();
      this._musicWasPlaying = this._musicPlaying || this._musicStarting;
      this.stopMusic();
    } else if (this._musicWasPlaying) {
      this._musicWasPlaying = false;
      this.startMusic();
    }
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

  /** Bright, rewarding chime for flying through a special ring -- an ascending major
   *  interval, deliberately pleasant and distinct from both playRingPass (amber, pitch
   *  scales with tier) and playRedRingHit (harsh noise burst). */
  playSpecialRingHit() {
    this._tone({ freq: 720, duration: 0.14, type: 'sine', gain: 0.14 });
    this._tone({ freq: 1080, duration: 0.2, type: 'sine', gain: 0.11, delay: 0.05 });
    this._tone({ freq: 1440, duration: 0.22, type: 'triangle', gain: 0.07, delay: 0.09 });
  }

  /** Short shimmering arpeggio for a combo shield absorbing a break -- distinct from
   *  playSpecialRingHit (awarding the shield) and playComboBreak/playRedRingHit (an
   *  unabsorbed break), so "saved!" reads as its own, more relieved kind of good. */
  playShieldSaved() {
    this._tone({ freq: 520, duration: 0.1, type: 'sine', gain: 0.1 });
    this._tone({ freq: 780, duration: 0.12, type: 'sine', gain: 0.1, delay: 0.06 });
    this._tone({ freq: 1040, duration: 0.16, type: 'sine', gain: 0.09, delay: 0.12 });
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

  /** Fetches + decodes the background track once, sharing the in-flight promise across
   *  callers. Never throws -- a missing/blocked file just means music silently never
   *  starts, per the no-console-errors requirement. */
  _loadMusicBuffer() {
    if (this._musicBuffer) return Promise.resolve(this._musicBuffer);
    if (this._musicBufferPromise) return this._musicBufferPromise;
    const ctx = this._ensureContext();
    if (!ctx) return Promise.resolve(null);

    this._musicBufferPromise = fetch(MUSIC_URL)
      .then((res) => res.arrayBuffer())
      .then((data) => ctx.decodeAudioData(data))
      .then((buffer) => {
        this._musicBuffer = buffer;
        return buffer;
      })
      .catch(() => null);
    return this._musicBufferPromise;
  }

  /** Starts (or, if already playing/loading, no-ops) the looping background track. Safe
   *  to call repeatedly from multiple gesture listeners -- see UI._setupAudioUnlock. */
  startMusic() {
    if (this.muted) return;
    const ctx = this._ensureContext();
    if (!ctx) return;
    if (this._musicPlaying || this._musicStarting) return;
    this._musicStarting = true;
    this._musicRequested = true;

    if (!this._musicMasterGain) {
      this._musicMasterGain = ctx.createGain();
      this._musicMasterGain.gain.value = 0;
      this._musicMasterGain.connect(ctx.destination);
    }

    this._loadMusicBuffer().then((buffer) => {
      this._musicStarting = false;
      // Bail if muted/stopped while the fetch+decode was in flight -- startMusic() may
      // be called again well before the file is ready.
      if (!buffer || this.muted || !this._musicRequested) return;

      this._musicPlaying = true;
      this._musicDucked = false;
      const now = ctx.currentTime;
      this._musicMasterGain.gain.cancelScheduledValues(now);
      this._musicMasterGain.gain.setValueAtTime(this._musicMasterGain.gain.value, now);
      this._musicMasterGain.gain.linearRampToValueAtTime(
        CONFIG.music.volume * this._musicVolumeScale,
        now + CONFIG.music.fadeInDuration,
      );

      this._queueMusicLoop(now);
    });
  }

  /** Schedules one pass of the track starting at `startTime`, with its own gain envelope
   *  that fades in/out over crossfadeDuration, then schedules the next pass to begin
   *  crossfadeDuration seconds before this one ends -- so consecutive passes overlap
   *  briefly instead of hard-cutting at the loop point (the source file is a full track
   *  with its own intro/outro, not an authored seamless loop). */
  _queueMusicLoop(startTime) {
    const ctx = this.ctx;
    const buffer = this._musicBuffer;
    const duration = buffer.duration;
    const crossfade = Math.min(CONFIG.music.crossfadeDuration, duration / 2);

    const source = ctx.createBufferSource();
    source.buffer = buffer;
    const gainNode = ctx.createGain();
    gainNode.gain.setValueAtTime(0, startTime);
    gainNode.gain.linearRampToValueAtTime(1, startTime + crossfade);
    gainNode.gain.setValueAtTime(1, startTime + duration - crossfade);
    gainNode.gain.linearRampToValueAtTime(0, startTime + duration);

    source.connect(gainNode).connect(this._musicMasterGain);
    source.start(startTime);
    source.stop(startTime + duration + 0.05);

    const entry = { source };
    this._musicSources.push(entry);
    source.onended = () => {
      this._musicSources = this._musicSources.filter((s) => s !== entry);
    };

    const nextStart = startTime + duration - crossfade;
    // Fire the JS scheduling call ~1s ahead of when the next source needs to start,
    // rather than exactly then, so setTimeout jitter can't leave an audible gap.
    const delayMs = Math.max(0, (nextStart - ctx.currentTime - 1) * 1000);
    this._musicTimer = setTimeout(() => {
      if (this._musicPlaying) this._queueMusicLoop(nextStart);
    }, delayMs);
  }

  /** Fades the music out and stops it. Idempotent. */
  stopMusic() {
    this._musicRequested = false;
    this._musicPlaying = false;
    this._musicStarting = false;
    if (this._musicTimer) {
      clearTimeout(this._musicTimer);
      this._musicTimer = null;
    }
    if (!this.ctx || !this._musicMasterGain) return;

    const now = this.ctx.currentTime;
    const fadeOut = 0.4;
    this._musicMasterGain.gain.cancelScheduledValues(now);
    this._musicMasterGain.gain.setValueAtTime(this._musicMasterGain.gain.value, now);
    this._musicMasterGain.gain.linearRampToValueAtTime(0, now + fadeOut);

    const sources = this._musicSources;
    this._musicSources = [];
    for (const { source } of sources) {
      try {
        source.stop(now + fadeOut + 0.05);
      } catch {
        // already stopped/ended
      }
    }
  }

  /** Lowers music under the mix -- used for the crash beat and while paused. No-op if
   *  music isn't currently playing. */
  duckMusic() {
    if (!this.ctx || !this._musicMasterGain || !this._musicPlaying) return;
    this._musicDucked = true;
    const now = this.ctx.currentTime;
    this._musicMasterGain.gain.cancelScheduledValues(now);
    this._musicMasterGain.gain.setValueAtTime(this._musicMasterGain.gain.value, now);
    this._musicMasterGain.gain.linearRampToValueAtTime(
      CONFIG.music.duckVolume * this._musicVolumeScale,
      now + CONFIG.music.duckDuration,
    );
  }

  /** Reverses duckMusic() -- smoothly restores the normal mix volume. */
  restoreMusicVolume() {
    if (!this.ctx || !this._musicMasterGain || !this._musicPlaying) return;
    this._musicDucked = false;
    const now = this.ctx.currentTime;
    this._musicMasterGain.gain.cancelScheduledValues(now);
    this._musicMasterGain.gain.setValueAtTime(this._musicMasterGain.gain.value, now);
    this._musicMasterGain.gain.linearRampToValueAtTime(
      CONFIG.music.volume * this._musicVolumeScale,
      now + CONFIG.music.restoreDuration,
    );
  }

  /** Current user-set music volume preference, 0..1 (independent of the mute toggle). */
  getMusicVolume() {
    return this._musicVolumeScale;
  }

  /** Live-updates the music volume preference (e.g. from a settings slider) and persists
   *  it. Ramps the currently-playing gain immediately so dragging the slider previews the
   *  change, respecting whatever duck state is currently active. */
  setMusicVolume(fraction) {
    this._musicVolumeScale = Math.max(0, Math.min(1, fraction));
    localStorage.setItem(MUSIC_VOLUME_KEY, String(this._musicVolumeScale));
    if (!this.ctx || !this._musicMasterGain || !this._musicPlaying) return;

    const now = this.ctx.currentTime;
    const base = this._musicDucked ? CONFIG.music.duckVolume : CONFIG.music.volume;
    this._musicMasterGain.gain.cancelScheduledValues(now);
    this._musicMasterGain.gain.setValueAtTime(this._musicMasterGain.gain.value, now);
    this._musicMasterGain.gain.linearRampToValueAtTime(base * this._musicVolumeScale, now + 0.08);
  }

  /** Fully tears down the music graph -- called from UI.dispose(). */
  disposeMusic() {
    this.stopMusic();
    if (this._musicMasterGain) {
      this._musicMasterGain.disconnect();
      this._musicMasterGain = null;
    }
  }
}
