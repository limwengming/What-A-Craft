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
  private rainActive = false;
  private rainSource: AudioBufferSourceNode | null = null;
  private rainGain: GainNode | null = null;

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
    if (this.rainActive) {
      this.syncRainAudio();
    }
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    this.syncRainAudio();
  }

  isMuted(): boolean {
    return this.muted;
  }

  setVolume(vol: number): void {
    this.volume = Math.max(0, Math.min(1, vol));
    this.syncRainAudio();
  }

  setRainActive(active: boolean): void {
    if (this.rainActive === active) return;
    this.rainActive = active;
    this.syncRainAudio();
  }

  private syncRainAudio(): void {
    const shouldPlay = this.rainActive && !this.muted && this.volume > 0.01;
    if (!shouldPlay) {
      if (this.rainGain && this.ctx) {
        this.rainGain.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.08);
      }
      if (!this.rainActive && this.rainSource) {
        try {
          this.rainSource.stop();
        } catch {
          // ignore already stopped
        }
        this.rainSource.disconnect();
        this.rainSource = null;
        this.rainGain = null;
      }
      return;
    }

    if (!this.ctx || !this.noiseBuffer || this.ctx.state !== 'running') return;
    if (!this.rainSource) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      src.loop = true;

      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 1450;
      bp.Q.value = 0.65;

      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.0001, this.ctx.currentTime);
      gain.gain.setTargetAtTime(this.volume * 0.085, this.ctx.currentTime, 0.25);

      src.connect(bp);
      bp.connect(gain);
      gain.connect(this.ctx.destination);
      src.start();
      this.rainSource = src;
      this.rainGain = gain;
    } else if (this.rainGain) {
      this.rainGain.gain.setTargetAtTime(this.volume * 0.085, this.ctx.currentTime, 0.15);
    }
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

  /**
   * Procedural C418-inspired ("Subwoofer Lullaby" / "Sweden" style) ambient soundtrack.
   * Synthesizes warm slow-tempo Rhodes/felt-piano chords + delicate sparse arpeggios via Web Audio
   * oscillators with low-pass warmth & soft echo tail. Pauses automatically when `!isPlaying`.
   */
  tickAmbientMusic(
    dt: number,
    isNight: boolean,
    dimension: 'overworld' | 'nether' | 'end' = 'overworld',
    isPlaying = true,
  ): void {
    if (!isPlaying || this.muted || this.musicVolume <= 0.01) return;
    if (!this.ctx || this.ctx.state !== 'running') return;

    this.musicTimer -= dt;
    if (this.musicTimer > 0) return;

    const now = this.ctx.currentTime;
    const step = this.musicStep++;
    // Play a quiet 6-chord phrase, then leave a natural atmospheric silence pause before the next piece
    const phraseIndex = step % 6;
    this.musicTimer =
      phraseIndex === 5
        ? 18.0 + Math.random() * 14.0
        : dimension === 'nether'
          ? 7.5 + Math.random() * 3.5
          : 5.6 + Math.random() * 2.8;

    const playRhodesVoice = (
      freq: number,
      startOffset: number,
      dur: number,
      amp: number,
      cutoffHz: number,
    ) => {
      if (!this.ctx) return;
      const t0 = now + startOffset;
      const sine = this.ctx.createOscillator();
      const tri = this.ctx.createOscillator();
      const overtone = this.ctx.createOscillator();
      const filter = this.ctx.createBiquadFilter();
      const gain = this.ctx.createGain();
      const triGain = this.ctx.createGain();
      const overGain = this.ctx.createGain();

      sine.type = 'sine';
      tri.type = 'triangle';
      overtone.type = 'sine';
      sine.frequency.setValueAtTime(freq, t0);
      // Slight chorus detune for warm electric piano character
      tri.frequency.setValueAtTime(freq * 1.0018, t0);
      overtone.frequency.setValueAtTime(freq * 2.0, t0);

      triGain.gain.setValueAtTime(0.32, t0);
      overGain.gain.setValueAtTime(0.11, t0);

      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(cutoffHz, t0);
      filter.frequency.exponentialRampToValueAtTime(Math.max(240, cutoffHz * 0.42), t0 + dur);

      const peak = this.musicVolume * amp;
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.linearRampToValueAtTime(peak, t0 + 0.18);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);

      sine.connect(filter);
      tri.connect(triGain);
      triGain.connect(filter);
      overtone.connect(overGain);
      overGain.connect(filter);
      filter.connect(gain);
      gain.connect(this.ctx.destination);

      sine.start(t0);
      tri.start(t0);
      overtone.start(t0);
      sine.stop(t0 + dur + 0.08);
      tri.stop(t0 + dur + 0.08);
      overtone.stop(t0 + dur + 0.08);
    };

    if (dimension === 'nether') {
      // Deep atmospheric volcanic drones & sparse fifths
      const netherChords = [
        [73.42, 110.0, 146.83],
        [65.41, 98.0, 130.81],
        [82.41, 123.47, 164.81],
        [61.74, 92.5, 123.47],
      ];
      const chord = netherChords[step % netherChords.length];
      chord.forEach((f, idx) => {
        playRhodesVoice(f, idx * 0.42, 6.2, 0.055, 520);
      });
      return;
    }

    if (dimension === 'end') {
      // Ethereal starry void open fifths & shimmering high bell harmonics
      const endChords = [
        [146.83, 220.0, 329.63, 493.88],
        [130.81, 196.0, 293.66, 440.0],
        [164.81, 246.94, 369.99, 554.37],
      ];
      const chord = endChords[step % endChords.length];
      chord.forEach((f, idx) => {
        playRhodesVoice(f, idx * 0.55, 5.8, idx === 3 ? 0.032 : 0.048, 1150);
      });
      return;
    }

    // Overworld Day ("Sweden" / "Subwoofer Lullaby" warm nostalgic progressions) vs Night (gentle minor 9ths)
    const dayChords = [
      [174.61, 220.0, 261.63, 329.63], // Fmaj7
      [220.0, 261.63, 329.63, 392.0],  // Am7
      [130.81, 196.0, 246.94, 293.66], // Cmaj9
      [196.0, 246.94, 293.66, 329.63], // G6
      [146.83, 220.0, 261.63, 329.63], // Dm9
      [174.61, 261.63, 329.63, 392.0], // Fmaj9
    ];
    const nightChords = [
      [146.83, 174.61, 220.0, 261.63], // Dm7
      [110.0, 164.81, 196.0, 246.94],  // Am9
      [174.61, 220.0, 261.63, 329.63], // Fmaj7
      [164.81, 196.0, 246.94, 293.66], // Em7
      [130.81, 196.0, 246.94, 329.63], // Cmaj7
      [146.83, 220.0, 261.63, 329.63], // Dm9
    ];
    const chords = isNight ? nightChords : dayChords;
    const chord = chords[step % chords.length];
    const cutoff = isNight ? 880 : 1280;

    // Gentle rolled electric piano chord + delicate delayed arpeggio echo
    chord.forEach((f, idx) => {
      const onset = idx * 0.28;
      playRhodesVoice(f, onset, 4.6, 0.048, cutoff);
    });
    // Sparse high melody bell note floating above the chord
    const melodyFreq = chord[(step + 2) % chord.length] * 2;
    playRhodesVoice(melodyFreq, 1.35, 3.8, 0.032, cutoff * 1.15);
    playRhodesVoice(melodyFreq, 1.72, 3.1, 0.012, cutoff * 0.85);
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

  playCreeperHiss(): void {
    if (this.muted || this.volume <= 0.001) return;
    this.unlock();
    if (!this.ctx || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;

    const hp = this.ctx.createBiquadFilter();
    hp.type = 'bandpass';
    hp.frequency.setValueAtTime(3400, now);
    hp.frequency.linearRampToValueAtTime(5200, now + 0.9);
    hp.Q.setValueAtTime(2.2, now);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(this.volume * 0.38, now + 0.08);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 1.05);

    src.connect(hp);
    hp.connect(gain);
    gain.connect(this.ctx.destination);
    src.start(now);
    src.stop(now + 1.08);
  }

  playBowShoot(charge = 1): void {
    if (this.muted || this.volume <= 0.001) return;
    this.unlock();
    if (!this.ctx || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const c = Math.max(0.25, Math.min(1, charge));

    // Bowstring twang
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime((240 + c * 150) * this.pitchJitter(0.06), now);
    osc.frequency.exponentialRampToValueAtTime(115, now + 0.14);
    gain.gain.setValueAtTime(this.volume * 0.28, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.16);

    // Arrow air whoosh
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1800 + c * 1100, now);
    bp.Q.setValueAtTime(1.4, now);
    const nGain = this.ctx.createGain();
    nGain.gain.setValueAtTime(this.volume * 0.22, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    noise.connect(bp);
    bp.connect(nGain);
    nGain.connect(this.ctx.destination);
    noise.start(now);
    noise.stop(now + 0.13);
  }

  playArrowHit(): void {
    if (this.muted || this.volume <= 0.001) return;
    this.unlock();
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(620 * this.pitchJitter(0.09), now);
    osc.frequency.exponentialRampToValueAtTime(240, now + 0.08);
    gain.gain.setValueAtTime(this.volume * 0.28, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.1);
  }

  playShieldBlock(): void {
    if (this.muted || this.volume <= 0.001) return;
    this.unlock();
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    // Solid wooden thud + metallic rim clang
    const thud = this.ctx.createOscillator();
    const thudGain = this.ctx.createGain();
    thud.type = 'triangle';
    thud.frequency.setValueAtTime(175 * this.pitchJitter(0.06), now);
    thud.frequency.exponentialRampToValueAtTime(72, now + 0.12);
    thudGain.gain.setValueAtTime(this.volume * 0.36, now);
    thudGain.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
    thud.connect(thudGain);
    thudGain.connect(this.ctx.destination);
    thud.start(now);
    thud.stop(now + 0.14);

    const clang = this.ctx.createOscillator();
    const clangGain = this.ctx.createGain();
    clang.type = 'square';
    clang.frequency.setValueAtTime(920 * this.pitchJitter(0.05), now);
    clang.frequency.exponentialRampToValueAtTime(480, now + 0.16);
    clangGain.gain.setValueAtTime(this.volume * 0.14, now);
    clangGain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    clang.connect(clangGain);
    clangGain.connect(this.ctx.destination);
    clang.start(now);
    clang.stop(now + 0.19);
  }

  playChew(): void {
    if (this.muted || this.volume <= 0.001) return;
    this.unlock();
    if (!this.ctx || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1050 * this.pitchJitter(0.18), now);
    bp.Q.setValueAtTime(1.8, now);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(this.volume * 0.26, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.085);
    noise.connect(bp);
    bp.connect(gain);
    gain.connect(this.ctx.destination);
    noise.start(now);
    noise.stop(now + 0.09);
  }

  playBurp(): void {
    if (this.muted || this.volume <= 0.001) return;
    this.unlock();
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(145, now);
    osc.frequency.exponentialRampToValueAtTime(92, now + 0.16);
    gain.gain.setValueAtTime(this.volume * 0.16, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.19);
  }

  playSlotClick(): void {
    this.playUiClick();
  }

  playXpPickup(step = 0): void {
    if (this.muted || this.volume <= 0.001) return;
    this.unlock();
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const base = 780 + (step % 5) * 95;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(base * this.pitchJitter(0.05), now);
    osc.frequency.exponentialRampToValueAtTime(base * 1.45, now + 0.09);
    gain.gain.setValueAtTime(this.volume * 0.19, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.12);
  }

  playEnchant(): void {
    if (this.muted || this.volume <= 0.001) return;
    this.unlock();
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const notes = [392.0, 523.25, 659.25, 783.99, 1046.5, 1318.5];
    notes.forEach((freq, i) => {
      const t = now + i * 0.055;
      const osc = this.ctx!.createOscillator();
      const gain = this.ctx!.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(this.volume * 0.18, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.34);
      osc.connect(gain);
      gain.connect(this.ctx!.destination);
      osc.start(t);
      osc.stop(t + 0.36);
    });
  }

  playPortalIgnite(): void {
    if (this.muted || this.volume <= 0.001) return;
    this.unlock();
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(220, now);
    osc.frequency.exponentialRampToValueAtTime(660, now + 0.38);
    gain.gain.setValueAtTime(this.volume * 0.32, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.45);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.48);
  }

  playPortalWarp(): void {
    if (this.muted || this.volume <= 0.001) return;
    this.unlock();
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    for (let i = 0; i < 2; i++) {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = i === 0 ? 'sine' : 'triangle';
      osc.frequency.setValueAtTime(i === 0 ? 150 : 300, now);
      osc.frequency.exponentialRampToValueAtTime(i === 0 ? 520 : 880, now + 0.45);
      osc.frequency.exponentialRampToValueAtTime(i === 0 ? 180 : 240, now + 0.9);
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(this.volume * 0.24, now + 0.18);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.95);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + 0.98);
    }
  }

  playFizz(): void {
    if (this.muted || this.volume <= 0.001) return;
    this.unlock();
    if (!this.ctx || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const hp = this.ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.setValueAtTime(2600, now);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(this.volume * 0.3, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.32);
    src.connect(hp);
    hp.connect(gain);
    gain.connect(this.ctx.destination);
    src.start(now);
    src.stop(now + 0.34);
  }

  playHoeTill(): void {
    this.playBreak('grass');
  }

  playEndermanScreech(): void {
    if (this.muted || this.volume <= 0.001) return;
    this.unlock();
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const osc1 = this.ctx.createOscillator();
    const osc2 = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc1.type = 'sawtooth';
    osc2.type = 'square';
    osc1.frequency.setValueAtTime(420, now);
    osc1.frequency.linearRampToValueAtTime(980, now + 0.28);
    osc1.frequency.exponentialRampToValueAtTime(190, now + 0.72);
    osc2.frequency.setValueAtTime(438, now);
    osc2.frequency.linearRampToValueAtTime(1040, now + 0.3);
    osc2.frequency.exponentialRampToValueAtTime(175, now + 0.72);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(this.volume * 0.22, now + 0.05);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.76);
    osc1.connect(gain);
    osc2.connect(gain);
    gain.connect(this.ctx.destination);
    osc1.start(now);
    osc2.start(now);
    osc1.stop(now + 0.78);
    osc2.stop(now + 0.78);
  }

  playEndermanTeleport(): void {
    if (this.muted || this.volume <= 0.001) return;
    this.unlock();
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(240, now);
    osc.frequency.exponentialRampToValueAtTime(1180, now + 0.11);
    osc.frequency.exponentialRampToValueAtTime(320, now + 0.22);
    gain.gain.setValueAtTime(this.volume * 0.28, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.25);
  }

  playDragonRoar(): void {
    if (this.muted || this.volume <= 0.001) return;
    this.unlock();
    if (!this.ctx || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(125, now);
    osc.frequency.linearRampToValueAtTime(72, now + 0.55);
    osc.frequency.exponentialRampToValueAtTime(42, now + 1.05);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(this.volume * 0.34, now + 0.12);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 1.1);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 1.15);
  }

  playDragonDeath(): void {
    if (this.muted || this.volume <= 0.001) return;
    this.unlock();
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    this.playExplosion();
    const fanfare = [261.63, 329.63, 392.0, 523.25, 659.25, 783.99, 1046.5];
    fanfare.forEach((f, i) => {
      const t = now + 0.25 + i * 0.11;
      const osc = this.ctx!.createOscillator();
      const gain = this.ctx!.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, t);
      gain.gain.setValueAtTime(this.volume * 0.22, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.65);
      osc.connect(gain);
      gain.connect(this.ctx!.destination);
      osc.start(t);
      osc.stop(t + 0.7);
    });
  }

  playTeleportWhoosh(): void {
    if (this.muted || this.volume <= 0.001) return;
    this.unlock();
    if (!this.ctx || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    // Swirling shimmer sweep + airy whoosh
    const osc = this.ctx.createOscillator();
    const oscGain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(190, now);
    osc.frequency.exponentialRampToValueAtTime(1320, now + 0.14);
    osc.frequency.exponentialRampToValueAtTime(360, now + 0.3);
    oscGain.gain.setValueAtTime(this.volume * 0.3, now);
    oscGain.gain.exponentialRampToValueAtTime(0.001, now + 0.32);
    osc.connect(oscGain);
    oscGain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.34);

    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1600, now);
    filter.frequency.exponentialRampToValueAtTime(420, now + 0.28);
    const nGain = this.ctx.createGain();
    nGain.gain.setValueAtTime(this.volume * 0.26, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.3);
    noise.connect(filter);
    filter.connect(nGain);
    nGain.connect(this.ctx.destination);
    noise.start(now);
    noise.stop(now + 0.32);
  }

  playFireIgnite(): void {
    if (this.muted || this.volume <= 0.001) return;
    this.unlock();
    if (!this.ctx || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    // Crisp metallic flint spark click + flame whoosh
    const click = this.ctx.createOscillator();
    const cGain = this.ctx.createGain();
    click.type = 'triangle';
    click.frequency.setValueAtTime(2400 * this.pitchJitter(0.1), now);
    click.frequency.exponentialRampToValueAtTime(700, now + 0.04);
    cGain.gain.setValueAtTime(this.volume * 0.28, now);
    cGain.gain.exponentialRampToValueAtTime(0.001, now + 0.045);
    click.connect(cGain);
    cGain.connect(this.ctx.destination);
    click.start(now);
    click.stop(now + 0.05);

    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1250, now + 0.02);
    filter.frequency.exponentialRampToValueAtTime(520, now + 0.24);
    const nGain = this.ctx.createGain();
    nGain.gain.setValueAtTime(0.001, now);
    nGain.gain.linearRampToValueAtTime(this.volume * 0.3, now + 0.04);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
    noise.connect(filter);
    filter.connect(nGain);
    nGain.connect(this.ctx.destination);
    noise.start(now + 0.01);
    noise.stop(now + 0.28);
  }

  playCrystalExplode(): void {
    if (this.muted || this.volume <= 0.001) return;
    this.unlock();
    if (!this.ctx) return;
    this.playExplosion();
    // High crystalline glass shatter overtone
    const now = this.ctx.currentTime;
    const tones = [1960, 1480, 1120];
    tones.forEach((f, idx) => {
      const osc = this.ctx!.createOscillator();
      const gain = this.ctx!.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, now + idx * 0.03);
      osc.frequency.exponentialRampToValueAtTime(f * 0.45, now + idx * 0.03 + 0.24);
      gain.gain.setValueAtTime(this.volume * 0.22, now + idx * 0.03);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.03 + 0.26);
      osc.connect(gain);
      gain.connect(this.ctx!.destination);
      osc.start(now + idx * 0.03);
      osc.stop(now + idx * 0.03 + 0.28);
    });
  }

  playDragonBreath(): void {
    if (this.muted || this.volume <= 0.001) return;
    this.unlock();
    if (!this.ctx || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(680, now);
    filter.frequency.exponentialRampToValueAtTime(240, now + 0.55);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(this.volume * 0.28, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.58);
    noise.connect(filter);
    filter.connect(gain);
    gain.connect(this.ctx.destination);
    noise.start(now);
    noise.stop(now + 0.6);
  }
}
