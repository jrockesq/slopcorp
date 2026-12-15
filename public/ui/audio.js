/**
 * Lightweight Web Audio API Synthesizer for SLOPCORP
 * Zero external audio assets required.
 */

const STORAGE_KEY = 'slopcorp_muted';

class SoundEngine {
  constructor() {
    this.ctx = null;
    this.muted = false;
    try {
      this.muted = localStorage.getItem(STORAGE_KEY) === '1';
    } catch {
      this.muted = false;
    }
  }

  _ensureCtx() {
    if (this.muted) return null;
    if (!this.ctx && typeof window !== 'undefined') {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  isMuted() {
    return this.muted;
  }

  toggleMute() {
    this.muted = !this.muted;
    try {
      localStorage.setItem(STORAGE_KEY, this.muted ? '1' : '0');
    } catch {
      // ignore storage errors
    }
    return this.muted;
  }

  _tone({ freq = 440, endFreq = null, duration = 0.08, type = 'sine', gain = 0.08, delay = 0 }) {
    const ctx = this._ensureCtx();
    if (!ctx) return;

    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (endFreq !== null) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + duration);
    }

    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(gain, now + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(g);
    g.connect(ctx.destination);

    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  click() {
    this._tone({ freq: 880, endFreq: 620, duration: 0.035, type: 'triangle', gain: 0.05 });
  }

  place() {
    this._tone({ freq: 340, endFreq: 510, duration: 0.07, type: 'sine', gain: 0.07 });
  }

  found() {
    this._tone({ freq: 440, duration: 0.09, type: 'triangle', gain: 0.07, delay: 0 });
    this._tone({ freq: 554.37, duration: 0.09, type: 'triangle', gain: 0.07, delay: 0.07 });
    this._tone({ freq: 659.25, duration: 0.14, type: 'triangle', gain: 0.08, delay: 0.14 });
  }

  merger() {
    // Slack-like crisp double ping
    this._tone({ freq: 587.33, duration: 0.11, type: 'sine', gain: 0.09, delay: 0 });
    this._tone({ freq: 880, duration: 0.18, type: 'sine', gain: 0.09, delay: 0.09 });
  }

  cash() {
    // Cash register double chime
    this._tone({ freq: 1318.5, duration: 0.08, type: 'triangle', gain: 0.07, delay: 0 });
    this._tone({ freq: 1975.5, duration: 0.16, type: 'triangle', gain: 0.07, delay: 0.065 });
  }

  gavel() {
    // Heavy Senate gavel thud + authoritative chord
    this._tone({ freq: 130, endFreq: 48, duration: 0.22, type: 'triangle', gain: 0.18, delay: 0 });
    this._tone({ freq: 110, endFreq: 42, duration: 0.18, type: 'sine', gain: 0.16, delay: 0.16 });
    this._tone({ freq: 293.66, duration: 0.35, type: 'sawtooth', gain: 0.04, delay: 0.18 });
    this._tone({ freq: 440, duration: 0.35, type: 'triangle', gain: 0.05, delay: 0.18 });
  }

  error() {
    this._tone({ freq: 180, endFreq: 120, duration: 0.12, type: 'sawtooth', gain: 0.06 });
  }

  victory() {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((f, idx) => {
      this._tone({ freq: f, duration: 0.18, type: 'triangle', gain: 0.08, delay: idx * 0.09 });
    });
  }

  chat() {
    this._tone({ freq: 987.77, endFreq: 1174.66, duration: 0.075, type: 'sine', gain: 0.05 });
  }
}

export const sound = new SoundEngine();
