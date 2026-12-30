/**
 * Lightweight zero-dependency Web Audio synthesizer for cozy village SFX
 * (lantern chimes, happy dog bark, cat meow, dialogue pop, victory fanfare).
 */
class SoundFX {
  constructor() {
    this.ctx = null;
  }

  _ensure() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) this.ctx = new AC();
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  playTone(freq, duration = 0.16, type = 'sine', gainVal = 0.12, delay = 0, endFreq = null) {
    const ctx = this._ensure();
    if (!ctx) return;
    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (endFreq !== null) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), now + duration);
    }
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(gainVal, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  playLanternPickup(comboIndex = 0) {
    const base = 523.25 * Math.pow(1.06, comboIndex % 10);
    this.playTone(base, 0.18, 'triangle', 0.14, 0);
    this.playTone(base * 1.25, 0.22, 'sine', 0.12, 0.07);
    this.playTone(base * 1.5, 0.34, 'sine', 0.11, 0.14);
  }

  playBark() {
    this.playTone(340, 0.09, 'triangle', 0.14, 0, 520);
    this.playTone(500, 0.10, 'triangle', 0.10, 0.05, 240);
    this.playTone(370, 0.09, 'triangle', 0.13, 0.17, 560);
  }

  playMeow() {
    this.playTone(560, 0.16, 'sine', 0.10, 0, 820);
    this.playTone(820, 0.26, 'sine', 0.09, 0.15, 490);
  }

  playTalk() {
    this.playTone(440, 0.09, 'sine', 0.09, 0, 540);
    this.playTone(587, 0.11, 'sine', 0.08, 0.07);
  }

  playVictory() {
    const notes = [523.25, 659.25, 783.99, 1046.5, 783.99, 1046.5];
    const times = [0, 0.12, 0.24, 0.38, 0.54, 0.68];
    notes.forEach((n, i) => {
      this.playTone(n, i === notes.length - 1 ? 0.65 : 0.2, 'triangle', 0.14, times[i]);
    });
  }
}

export const sfx = new SoundFX();
