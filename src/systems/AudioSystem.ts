import * as THREE from 'three';

export type EclipseAudioState = {
  obscuration: number;
  isTotality: boolean;
  playerSpeed: number;
  visionRisk: number;
};

type AudioBus = 'ambience' | 'sfx' | 'ui';

/** A small, self-contained Web Audio soundscape with no runtime downloads. */
export class AudioSystem {
  private context: AudioContext | null = null;
  private master: GainNode | null = null;
  private ambienceBus: GainNode | null = null;
  private sfxBus: GainNode | null = null;
  private uiBus: GainNode | null = null;
  private windSource: AudioBufferSourceNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private windGain: GainNode | null = null;
  private murmurSource: AudioBufferSourceNode | null = null;
  private murmurFilter: BiquadFilterNode | null = null;
  private murmurGain: GainNode | null = null;
  private nightTone: OscillatorNode | null = null;
  private nightGain: GainNode | null = null;
  private unlocked = false;
  private mutedState = false;
  private nextStepAt = 0;
  private nextBirdAt = 4;
  private elapsed = 0;
  private warningCooldown = 0;

  get muted(): boolean {
    return this.mutedState;
  }

  get isUnlocked(): boolean {
    return this.unlocked;
  }

  async unlock(): Promise<void> {
    if (this.unlocked && this.context) {
      if (this.context.state !== 'running') await this.context.resume();
      return;
    }
    const AudioContextClass =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioContextClass) return;

    this.context = new AudioContextClass();
    this.master = this.context.createGain();
    this.ambienceBus = this.context.createGain();
    this.sfxBus = this.context.createGain();
    this.uiBus = this.context.createGain();
    this.ambienceBus.gain.value = 0.45;
    this.sfxBus.gain.value = 0.75;
    this.uiBus.gain.value = 0.58;
    this.ambienceBus.connect(this.master);
    this.sfxBus.connect(this.master);
    this.uiBus.connect(this.master);
    this.master.connect(this.context.destination);
    this.master.gain.value = this.mutedState ? 0 : 0.86;
    this.createAmbientBed();
    await this.context.resume();
    this.unlocked = true;
  }

  setMuted(muted: boolean): void {
    this.mutedState = muted;
    if (!this.context || !this.master) return;
    this.master.gain.setTargetAtTime(muted ? 0 : 0.86, this.context.currentTime, 0.025);
  }

  toggleMuted(): boolean {
    this.setMuted(!this.mutedState);
    return this.mutedState;
  }

  update(deltaSeconds: number, state: EclipseAudioState): void {
    const delta = THREE.MathUtils.clamp(deltaSeconds, 0, 0.1);
    this.elapsed += delta;
    this.warningCooldown = Math.max(0, this.warningCooldown - delta);
    if (!this.context || this.context.state !== 'running') return;
    const now = this.context.currentTime;
    const darkness = THREE.MathUtils.clamp(state.obscuration, 0, 1);

    this.windGain?.gain.setTargetAtTime(0.16 - darkness * 0.055, now, 0.7);
    this.windFilter?.frequency.setTargetAtTime(720 - darkness * 390, now, 0.7);
    this.murmurGain?.gain.setTargetAtTime(0.033 + darkness * 0.032, now, 0.65);
    this.murmurFilter?.frequency.setTargetAtTime(540 - darkness * 145, now, 0.6);
    this.nightGain?.gain.setTargetAtTime(state.isTotality ? 0.032 : darkness * 0.009, now, 0.8);

    if (state.playerSpeed > 0.55 && now >= this.nextStepAt) {
      this.playFootstep(state.playerSpeed);
      this.nextStepAt = now + THREE.MathUtils.clamp(0.58 - state.playerSpeed * 0.035, 0.27, 0.52);
    }

    if (!state.isTotality && darkness < 0.78 && this.elapsed >= this.nextBirdAt) {
      this.playBird();
      this.nextBirdAt = this.elapsed + 6.5 + ((Math.sin(this.elapsed * 12.37) + 1) * 0.5) * 8;
    }

    if (state.visionRisk > 0.42 && this.warningCooldown <= 0) {
      this.warning();
      this.warningCooldown = 1.35;
    }
  }

  pickup(): void {
    const context = this.context;
    if (!context) return;
    const now = context.currentTime;
    this.tone(310, 520, 0.19, 0.085, 'triangle', 'sfx', now);
    this.tone(610, 820, 0.14, 0.04, 'sine', 'ui', now + 0.07);
  }

  glassesRaise(): void {
    this.noiseSweep(1250, 260, 0.26, 0.07, 'sfx');
    this.tone(180, 260, 0.2, 0.035, 'sine', 'ui');
  }

  glassesLower(): void {
    this.noiseSweep(380, 1120, 0.2, 0.052, 'sfx');
    this.tone(250, 160, 0.17, 0.028, 'sine', 'ui');
  }

  contact(index: 1 | 2 | 3 | 4): void {
    const base = index === 2 || index === 3 ? 196 : 246.94;
    const now = this.context?.currentTime ?? 0;
    this.tone(base, base * 1.5, 0.55, 0.05, 'sine', 'ui', now);
    this.tone(base * 2, base * 2.45, 0.68, 0.028, 'sine', 'ui', now + 0.12);
  }

  crowdReaction(): void {
    this.noiseSweep(280, 880, 1.3, 0.075, 'ambience');
    const now = this.context?.currentTime ?? 0;
    this.tone(130.81, 196, 1.15, 0.034, 'sine', 'ambience', now);
    this.tone(196, 293.66, 1.25, 0.028, 'sine', 'ambience', now + 0.07);
  }

  warning(): void {
    const now = this.context?.currentTime ?? 0;
    this.tone(1180, 860, 0.13, 0.033, 'sine', 'ui', now);
    this.tone(920, 650, 0.18, 0.026, 'sine', 'ui', now + 0.13);
  }

  dispose(): void {
    this.windSource?.stop();
    this.murmurSource?.stop();
    this.nightTone?.stop();
    this.windSource = null;
    this.murmurSource = null;
    this.nightTone = null;
    void this.context?.close();
    this.context = null;
    this.master = null;
    this.unlocked = false;
  }

  private createAmbientBed(): void {
    const context = this.context;
    if (!context || !this.ambienceBus) return;
    const buffer = this.createNoiseBuffer(7);

    this.windSource = context.createBufferSource();
    this.windFilter = context.createBiquadFilter();
    this.windGain = context.createGain();
    this.windSource.buffer = buffer;
    this.windSource.loop = true;
    this.windFilter.type = 'lowpass';
    this.windFilter.frequency.value = 720;
    this.windFilter.Q.value = 0.7;
    this.windGain.gain.value = 0.16;
    this.windSource.connect(this.windFilter).connect(this.windGain).connect(this.ambienceBus);
    this.windSource.start();

    this.murmurSource = context.createBufferSource();
    this.murmurFilter = context.createBiquadFilter();
    this.murmurGain = context.createGain();
    this.murmurSource.buffer = buffer;
    this.murmurSource.loop = true;
    this.murmurSource.playbackRate.value = 0.72;
    this.murmurFilter.type = 'bandpass';
    this.murmurFilter.frequency.value = 540;
    this.murmurFilter.Q.value = 2.8;
    this.murmurGain.gain.value = 0.033;
    this.murmurSource.connect(this.murmurFilter).connect(this.murmurGain).connect(this.ambienceBus);
    this.murmurSource.start(0, 1.31);

    this.nightTone = context.createOscillator();
    this.nightGain = context.createGain();
    this.nightTone.type = 'sine';
    this.nightTone.frequency.value = 61;
    this.nightGain.gain.value = 0;
    this.nightTone.connect(this.nightGain).connect(this.ambienceBus);
    this.nightTone.start();
  }

  private createNoiseBuffer(seconds: number): AudioBuffer {
    const context = this.context;
    if (!context) throw new Error('Audio context is not initialized.');
    const length = Math.floor(context.sampleRate * seconds);
    const buffer = context.createBuffer(1, length, context.sampleRate);
    const data = buffer.getChannelData(0);
    let seed = 0x9e3779b9;
    let filtered = 0;
    for (let index = 0; index < length; index += 1) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const white = (seed / 0xffffffff) * 2 - 1;
      filtered = filtered * 0.985 + white * 0.015;
      data[index] = filtered * 2.8;
    }
    return buffer;
  }

  private busNode(bus: AudioBus): GainNode | null {
    if (bus === 'ambience') return this.ambienceBus;
    if (bus === 'ui') return this.uiBus;
    return this.sfxBus;
  }

  private tone(
    fromHz: number,
    toHz: number,
    duration: number,
    volume: number,
    type: OscillatorType,
    bus: AudioBus,
    startAt?: number,
  ): void {
    const context = this.context;
    const destination = this.busNode(bus);
    if (!context || !destination || context.state !== 'running') return;
    const start = startAt ?? context.currentTime;
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(Math.max(20, fromHz), start);
    oscillator.frequency.exponentialRampToValueAtTime(Math.max(20, toHz), start + duration);
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(volume, start + Math.min(0.025, duration * 0.2));
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    oscillator.connect(gain).connect(destination);
    oscillator.start(start);
    oscillator.stop(start + duration + 0.02);
  }

  private noiseSweep(fromHz: number, toHz: number, duration: number, volume: number, bus: AudioBus): void {
    const context = this.context;
    const destination = this.busNode(bus);
    if (!context || !destination || context.state !== 'running') return;
    const now = context.currentTime;
    const source = context.createBufferSource();
    const filter = context.createBiquadFilter();
    const gain = context.createGain();
    source.buffer = this.createNoiseBuffer(Math.max(0.5, duration));
    filter.type = 'bandpass';
    filter.Q.value = 1.15;
    filter.frequency.setValueAtTime(fromHz, now);
    filter.frequency.exponentialRampToValueAtTime(toHz, now + duration);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(volume, now + Math.min(0.06, duration * 0.28));
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    source.connect(filter).connect(gain).connect(destination);
    source.start(now);
    source.stop(now + duration + 0.02);
  }

  private playFootstep(speed: number): void {
    const pitch = 155 + Math.min(speed, 10) * 7;
    this.noiseSweep(pitch * 1.6, pitch, 0.085, 0.025, 'sfx');
  }

  private playBird(): void {
    const context = this.context;
    if (!context) return;
    const now = context.currentTime;
    this.tone(1450, 2140, 0.09, 0.012, 'sine', 'ambience', now);
    this.tone(1840, 1290, 0.11, 0.01, 'sine', 'ambience', now + 0.105);
  }
}
