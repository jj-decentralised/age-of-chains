// Procedural Web Audio API sound effects inspired by Age of Empires II
class SoundEngine {
  private ctx: AudioContext | null = null;
  public muted = false;

  private ensure(): AudioContext | null {
    if (this.muted) return null;
    if (!this.ctx && typeof window !== 'undefined') {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AC) this.ctx = new AC();
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private tone(freq: number, dur: number, type: OscillatorType = 'triangle', gainVal = 0.08, delay = 0, freqEnd?: number) {
    const ctx = this.ensure();
    if (!ctx) return;
    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (freqEnd) osc.frequency.exponentialRampToValueAtTime(freqEnd, now + dur);
    gain.gain.setValueAtTime(gainVal, now);
    gain.gain.exponentialRampToValueAtTime(0.0008, now + dur);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + dur + 0.02);
  }

  playSelect() {
    this.tone(520, 0.06, 'sine', 0.05, 0, 680);
  }

  playMove() {
    this.tone(360, 0.07, 'triangle', 0.05, 0, 260);
  }

  playAttackOrder() {
    this.tone(240, 0.09, 'sawtooth', 0.06, 0, 180);
    this.tone(320, 0.08, 'square', 0.04, 0.04, 210);
  }

  playSword() {
    this.tone(900 + Math.random() * 400, 0.05, 'sawtooth', 0.03, 0, 220);
  }

  playArrow() {
    this.tone(680, 0.08, 'triangle', 0.03, 0, 240);
  }

  playBuildComplete() {
    this.tone(392, 0.12, 'triangle', 0.08, 0);
    this.tone(523.25, 0.16, 'triangle', 0.08, 0.09);
  }

  playTrainComplete() {
    this.tone(440, 0.09, 'sine', 0.06, 0);
    this.tone(587.33, 0.14, 'sine', 0.06, 0.07);
  }

  playSkill() {
    this.tone(440, 0.18, 'sawtooth', 0.07, 0, 880);
    this.tone(660, 0.22, 'sine', 0.07, 0.08, 1100);
  }

  playWololo() {
    // Classic AoE2 monk conversion warble!
    this.tone(330, 0.14, 'sine', 0.09, 0, 440);
    this.tone(440, 0.14, 'sine', 0.09, 0.14, 350);
    this.tone(350, 0.22, 'sine', 0.09, 0.28, 520);
  }

  playAgeUp() {
    const notes = [261.63, 329.63, 392.0, 523.25];
    notes.forEach((n, i) => this.tone(n, 0.25, 'triangle', 0.09, i * 0.11));
  }

  playHorn() {
    this.tone(196, 0.35, 'sawtooth', 0.07, 0, 220);
    this.tone(293.66, 0.45, 'sawtooth', 0.06, 0.15, 293.66);
  }

  playVictory() {
    const notes = [392, 523.25, 659.25, 783.99, 1046.5];
    notes.forEach((n, i) => this.tone(n, 0.3, 'triangle', 0.1, i * 0.13));
  }

  playDefeat() {
    const notes = [330, 293.66, 261.63, 196];
    notes.forEach((n, i) => this.tone(n, 0.32, 'sawtooth', 0.07, i * 0.16));
  }
}

export const sound = new SoundEngine();
