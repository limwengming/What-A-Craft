import { SoundGroup } from './blocks';

/**
 * Self-contained procedural Web Audio synthesizer for VoxelCraft.
 * Covers UI hover/click, mining ticks, material break/place, hurt, eat, TNT fuse & explosion,
 * chest open, drop/pickup, footsteps, jumps, splashes, and advancements.
 */
export class VoxelAudio {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private muted = false;
  private volume = 0.65;
  private musicVolume = 0.38;
  private musicTimer = 3.5;
  private musicStep = 0;

  unlock(): void {
    if (typeof window === 'undefined') return;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.noiseBuffer = this.createNoiseBuffer(this.ctx);
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
  }

  isMuted(): boolean {
    return this.muted;
  }

  setVolume(vol: number): void {
    this.volume = Math.max(0, Math.min(1, vol));
  }

  getVolume(): number {
    return this.volume;
  }

  setMusicVolume(vol: number): void {
    this.musicVolume = Math.max(0, Math.min(1, vol));
  }

  getMusicVolume(): number {
    return this.musicVolume;
  }

  /** Gentle procedural piano-like ambient day/night notes (C418-inspired calm chords) */
  tickAmbientMusic(dt: number, isNight: boolean): void {
    if (this.muted || this.musicVolume <= 0.01) return;
    if (!this.ctx || this.ctx.state !== 'running') return;

    this.musicTimer -= dt;
    if (this.musicTimer > 0) return;
    this.musicTimer = isNight ? 5.2 + Math.random() * 3.8 : 4.2 + Math.random() * 3.2;

    const dayScale = [261.63, 293.66, 329.63, 392.0, 440.0, 523.25, 587.33];
    const nightScale = [220.0, 246.94, 261.63, 329.63, 349.23, 392.0, 440.0];
    const scale = isNight ? nightScale : dayScale;
    const freq = scale[(this.musicStep * 3 + Math.floor(Math.random() * 2)) % scale.length];
    this.musicStep++;

    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const harm = this.ctx.createOscillator();
    const filter = this.ctx.createBiquadFilter();
    const gain = this.ctx.createGain();

    osc.type = 'sine';
    harm.type = 'triangle';
    osc.frequency.setValueAtTime(freq, now);
    harm.frequency.setValueAtTime(freq * 2, now);

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(isNight ? 900 : 1400, now);

    const peak = this.musicVolume * 0.075;
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(peak, now + 0.14);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 3.4);

    osc.connect(filter);
    harm.connect(filter);
    filter.connect(gain);
    gain.connect(this.ctx.destination);

    osc.start(now);
    harm.start(now);
    osc.stop(now + 3.5);
    harm.stop(now + 3.5);
  }

  private createNoiseBuffer(ctx: AudioContext): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * 0.6);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  private pitchJitter(spread = 0.08): number {
    return 1 + (Math.random() * 2 - 1) * spread;
  }

  playUiHover(): void {
    if (this.muted || this.volume <= 0.001) return;
    if (!this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(680, now);
    gain.gain.setValueAtTime(this.volume * 0.04, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.025);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.03);
  }

  playUiClick(): void {
    if (this.muted || this.volume <= 0.001) return;
    this.unlock();
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(540, now);
    osc.frequency.exponentialRampToValueAtTime(320, now + 0.045);
    gain.gain.setValueAtTime(this.volume * 0.16, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.05);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.055);
  }

  playMiningTick(group: SoundGroup): void {
    if (this.muted || this.volume <= 0.001) return;
    this.unlock();
    if (!this.ctx || !this.noiseBuffer) return;

    const now = this.ctx.currentTime;
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    const jitter = this.pitchJitter(0.14);
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(
      (group === 'stone' ? 1150 : group === 'wood' ? 620 : group === 'glass' ? 2100 : 880) * jitter,
      now,
    );
    filter.Q.setValueAtTime(1.5, now);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(this.volume * 0.16, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.055);

    noise.connect(filter);
    filter.connect(gain);
    gain.connect(this.ctx.destination);
    noise.start(now);
    noise.stop(now + 0.06);
  }

  playBreak(group: SoundGroup): void {
    if (this.muted || this.volume <= 0.001) return;
    this.unlock();
    if (!this.ctx || !this.noiseBuffer) return;

    const now = this.ctx.currentTime;
    const master = this.ctx.createGain();
    master.gain.setValueAtTime(this.volume * 0.44, now);
    master.connect(this.ctx.destination);

    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    const jitter = this.pitchJitter(0.1);
    if (group === 'glass') {
      filter.type = 'highpass';
      filter.frequency.setValueAtTime(2400 * jitter, now);
    } else if (group === 'stone') {
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(920 * jitter, now);
      filter.Q.setValueAtTime(1.4, now);
    } else if (group === 'wood') {
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(520 * jitter, now);
      filter.Q.setValueAtTime(1.8, now);
    } else if (group === 'sand') {
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(1750 * jitter, now);
      filter.Q.setValueAtTime(0.8, now);
    } else {
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(1100 * jitter, now);
    }

    const env = this.ctx.createGain();
    const dur = group === 'glass' ? 0.18 : 0.14;
    env.gain.setValueAtTime(0.001, now);
    env.gain.linearRampToValueAtTime(0.85, now + 0.008);
    env.gain.exponentialRampToValueAtTime(0.001, now + dur);

    noise.connect(filter);
    filter.connect(env);
    env.connect(master);
    noise.start(now);
    noise.stop(now + dur + 0.02);

    const osc = this.ctx.createOscillator();
    const oscGain = this.ctx.createGain();
    if (group === 'glass') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(1850 * jitter, now);
      osc.frequency.exponentialRampToValueAtTime(920 * jitter, now + 0.14);
    } else if (group === 'stone') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(175 * jitter, now);
      osc.frequency.exponentialRampToValueAtTime(68, now + 0.09);
    } else if (group === 'wood') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(245 * jitter, now);
      osc.frequency.exponentialRampToValueAtTime(115, now + 0.085);
    } else {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(140 * jitter, now);
      osc.frequency.exponentialRampToValueAtTime(58, now + 0.08);
    }

    oscGain.gain.setValueAtTime(0.42, now);
    oscGain.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
    osc.connect(oscGain);
    oscGain.connect(master);
    osc.start(now);
    osc.stop(now + 0.13);
  }

  playPlace(group: SoundGroup): void {
    if (this.muted || this.volume <= 0.001) return;
    this.unlock();
    if (!this.ctx) return;

    const now = this.ctx.currentTime;
    const jitter = this.pitchJitter(0.08);
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();

    const baseFreq =
      group === 'stone'
        ? 230
        : group === 'wood'
          ? 295
          : group === 'glass'
            ? 640
            : group === 'sand'
              ? 190
              : 175;

    osc.type = group === 'glass' ? 'sine' : 'triangle';
    osc.frequency.setValueAtTime(baseFreq * jitter, now);
    osc.frequency.exponentialRampToValueAtTime(baseFreq * 0.56 * jitter, now + 0.075);

    gain.gain.setValueAtTime(this.volume * 0.34, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.085);

    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.09);
  }

  playFuse(): void {
    if (this.muted || this.volume <= 0.001) return;
    this.unlock();
    if (!this.ctx || !this.noiseBuffer) return;

    const now = this.ctx.currentTime;
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.setValueAtTime(3200, now);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(this.volume * 0.28, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.52);

    noise.connect(filter);
    filter.connect(gain);
    gain.connect(this.ctx.destination);
    noise.start(now);
    noise.stop(now + 0.55);
  }

  playExplosion(): void {
    if (this.muted || this.volume <= 0.001) return;
    this.unlock();
    if (!this.ctx || !this.noiseBuffer) return;

    const now = this.ctx.currentTime;
    // Deep sub-bass boom
    const osc = this.ctx.createOscillator();
    const oscGain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(115, now);
    osc.frequency.exponentialRampToValueAtTime(26, now + 0.55);
    oscGain.gain.setValueAtTime(this.volume * 0.55, now);
    oscGain.gain.exponentialRampToValueAtTime(0.001, now + 0.58);
    osc.connect(oscGain);
    oscGain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.6);

    // Crashing lowpass noise blast
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(950, now);
    filter.frequency.exponentialRampToValueAtTime(140, now + 0.55);
    const nGain = this.ctx.createGain();
    nGain.gain.setValueAtTime(this.volume * 0.65, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.58);
    noise.connect(filter);
    filter.connect(nGain);
    nGain.connect(this.ctx.destination);
    noise.start(now);
    noise.stop(now + 0.6);
  }

  playHurt(): void {
    if (this.muted || this.volume <= 0.001) return;
    this.unlock();
    if (!this.ctx) return;

    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(195, now);
    osc.frequency.exponentialRampToValueAtTime(75, now + 0.14);
    gain.gain.setValueAtTime(this.volume * 0.36, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.17);
  }

  playEat(): void {
    if (this.muted || this.volume <= 0.001) return;
    this.unlock();
    if (!this.ctx || !this.noiseBuffer) return;

    const now = this.ctx.currentTime;
    for (let i = 0; i < 3; i++) {
      const t = now + i * 0.08;
      const noise = this.ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(1450 * this.pitchJitter(0.15), t);
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(this.volume * 0.22, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.055);
      noise.connect(filter);
      filter.connect(gain);
      gain.connect(this.ctx.destination);
      noise.start(t);
      noise.stop(t + 0.06);
    }
  }

  playChestOpen(): void {
    if (this.muted || this.volume <= 0.001) return;
    this.unlock();
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(210, now);
    osc.frequency.linearRampToValueAtTime(310, now + 0.12);
    gain.gain.setValueAtTime(this.volume * 0.22, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.15);
  }

  playChestClose(): void {
    if (this.muted || this.volume <= 0.001) return;
    this.unlock();
    if (!this.ctx) return;
    const now = this.ctx.currentTime;

    const squeak = this.ctx.createOscillator();
    const sGain = this.ctx.createGain();
    squeak.type = 'triangle';
    squeak.frequency.setValueAtTime(295, now);
    squeak.frequency.exponentialRampToValueAtTime(170, now + 0.12);
    sGain.gain.setValueAtTime(this.volume * 0.2, now);
    sGain.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
    squeak.connect(sGain);
    sGain.connect(this.ctx.destination);
    squeak.start(now);
    squeak.stop(now + 0.14);

    // Lid latch thud
    const thud = this.ctx.createOscillator();
    const tGain = this.ctx.createGain();
    thud.type = 'sine';
    thud.frequency.setValueAtTime(140, now + 0.08);
    thud.frequency.exponentialRampToValueAtTime(68, now + 0.15);
    tGain.gain.setValueAtTime(this.volume * 0.22, now + 0.08);
    tGain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    thud.connect(tGain);
    tGain.connect(this.ctx.destination);
    thud.start(now + 0.08);
    thud.stop(now + 0.17);
  }

  playLevelUp(): void {
    this.playAdvancement();
  }

  playPickup(): void {
    if (this.muted || this.volume <= 0.001) return;
    this.unlock();
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(620, now);
    osc.frequency.exponentialRampToValueAtTime(1040, now + 0.07);
    gain.gain.setValueAtTime(this.volume * 0.18, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.085);
  }

  playDrop(): void {
    if (this.muted || this.volume <= 0.001) return;
    this.unlock();
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(420, now);
    osc.frequency.exponentialRampToValueAtTime(240, now + 0.07);
    gain.gain.setValueAtTime(this.volume * 0.15, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.085);
  }

  playAdvancement(): void {
    if (this.muted || this.volume <= 0.001) return;
    this.unlock();
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, i) => {
      const t = now + i * 0.075;
      const osc = this.ctx!.createOscillator();
      const gain = this.ctx!.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(this.volume * 0.18, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
      osc.connect(gain);
      gain.connect(this.ctx!.destination);
      osc.start(t);
      osc.stop(t + 0.24);
    });
  }

  playFootstep(group: SoundGroup): void {
    if (this.muted || this.volume <= 0.001) return;
    if (!this.ctx || !this.noiseBuffer || this.ctx.state !== 'running') return;

    const now = this.ctx.currentTime;
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = group === 'glass' ? 'highpass' : 'bandpass';
    const freq =
      group === 'glass'
        ? 2350
        : group === 'water'
          ? 700
          : group === 'stone'
            ? 1050
            : group === 'wood'
              ? 620
              : group === 'sand'
                ? 1600
                : 820;
    filter.frequency.setValueAtTime(freq * this.pitchJitter(0.12), now);
    filter.Q.setValueAtTime(group === 'water' ? 0.9 : 1.2, now);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(this.volume * 0.11, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.065);

    noise.connect(filter);
    filter.connect(gain);
    gain.connect(this.ctx.destination);
    noise.start(now);
    noise.stop(now + 0.07);
  }

  playJump(): void {
    if (this.muted || this.volume <= 0.001) return;
    this.unlock();
    if (!this.ctx) return;

    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(145 * this.pitchJitter(0.05), now);
    osc.frequency.exponentialRampToValueAtTime(265, now + 0.08);
    gain.gain.setValueAtTime(this.volume * 0.14, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.1);
  }

  playSplash(): void {
    if (this.muted || this.volume <= 0.001) return;
    if (!this.ctx || !this.noiseBuffer || this.ctx.state !== 'running') return;

    const now = this.ctx.currentTime;
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1250, now);
    filter.frequency.exponentialRampToValueAtTime(420, now + 0.24);
    filter.Q.setValueAtTime(1.0, now);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(this.volume * 0.24, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
    noise.connect(filter);
    filter.connect(gain);
    gain.connect(this.ctx.destination);
    noise.start(now);
    noise.stop(now + 0.26);
  }

  playMobHit(): void {
    if (this.muted || this.volume <= 0.001) return;
    this.unlock();
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(260 * this.pitchJitter(0.1), now);
    osc.frequency.exponentialRampToValueAtTime(95, now + 0.11);
    gain.gain.setValueAtTime(this.volume * 0.3, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.13);
  }

  playMobDeath(): void {
    if (this.muted || this.volume <= 0.001) return;
    this.unlock();
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(210, now);
    osc.frequency.exponentialRampToValueAtTime(60, now + 0.22);
    gain.gain.setValueAtTime(this.volume * 0.34, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.25);
  }

  playLeverClick(on: boolean): void {
    if (this.muted || this.volume <= 0.001) return;
    this.unlock();
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(on ? 520 : 390, now);
    osc.frequency.exponentialRampToValueAtTime(on ? 640 : 290, now + 0.04);
    gain.gain.setValueAtTime(this.volume * 0.16, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.05);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.055);
  }

  playToolBreak(): void {
    if (this.muted || this.volume <= 0.001) return;
    this.unlock();
    if (!this.ctx || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(750, now);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(this.volume * 0.4, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    noise.connect(filter);
    filter.connect(gain);
    gain.connect(this.ctx.destination);
    noise.start(now);
    noise.stop(now + 0.17);
  }

  playVillagerHrm(): void {
    if (this.muted || this.volume <= 0.001) return;
    this.unlock();
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const filter = this.ctx.createBiquadFilter();
    const gain = this.ctx.createGain();
    const base = 165 * this.pitchJitter(0.1);
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(base, now);
    osc.frequency.linearRampToValueAtTime(base * 1.16, now + 0.08);
    osc.frequency.linearRampToValueAtTime(base * 0.92, now + 0.24);
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(640, now);
    filter.Q.setValueAtTime(3.2, now);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(this.volume * 0.24, now + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.28);
  }

  playDoorCreak(open: boolean): void {
    if (this.muted || this.volume <= 0.001) return;
    this.unlock();
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const filter = this.ctx.createBiquadFilter();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    const startFreq = open ? 165 : 235;
    const endFreq = open ? 245 : 145;
    osc.frequency.setValueAtTime(startFreq * this.pitchJitter(0.06), now);
    osc.frequency.exponentialRampToValueAtTime(endFreq, now + 0.14);

    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(520, now);
    filter.Q.setValueAtTime(2.4, now);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(this.volume * 0.24, now + 0.018);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.17);

    // Subtle wooden latch thud
    const thud = this.ctx.createOscillator();
    const thudGain = this.ctx.createGain();
    thud.type = 'triangle';
    thud.frequency.setValueAtTime(open ? 140 : 115, now + 0.09);
    thud.frequency.exponentialRampToValueAtTime(65, now + 0.15);
    thudGain.gain.setValueAtTime(this.volume * 0.18, now + 0.09);
    thudGain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    thud.connect(thudGain);
    thudGain.connect(this.ctx.destination);
    thud.start(now + 0.09);
    thud.stop(now + 0.17);
  }

  playShearSnip(): void {
    if (this.muted || this.volume <= 0.001) return;
    this.unlock();
    if (!this.ctx || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;

    // Two crisp metallic scissor snips
    for (let i = 0; i < 2; i++) {
      const t = now + i * 0.055;
      const noise = this.ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;
      const hp = this.ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.setValueAtTime(3400 * this.pitchJitter(0.08), t);
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(this.volume * 0.26, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.045);
      noise.connect(hp);
      hp.connect(gain);
      gain.connect(this.ctx.destination);
      noise.start(t);
      noise.stop(t + 0.05);

      const ping = this.ctx.createOscillator();
      const pingGain = this.ctx.createGain();
      ping.type = 'triangle';
      ping.frequency.setValueAtTime(2200 + i * 350, t);
      ping.frequency.exponentialRampToValueAtTime(1150, t + 0.04);
      pingGain.gain.setValueAtTime(this.volume * 0.14, t);
      pingGain.gain.exponentialRampToValueAtTime(0.001, t + 0.045);
      ping.connect(pingGain);
      pingGain.connect(this.ctx.destination);
      ping.start(t);
      ping.stop(t + 0.05);
    }
  }

  playSlotClick(): void {
    this.playUiClick();
  }
}
