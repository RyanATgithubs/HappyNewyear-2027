import * as THREE from 'three';

/**
 * Native Web Audio API 3D Procedural-Hybrid Pyrotechnic Sound Engine:
 * - Zero external audio file failure risk: synthesizes and caches high-definition transient buffers
 *   + a custom 1.6s Concrete Eskinita Alley Impulse Response (with 38ms & 68ms hollow-block slapback!)
 * - Speed-of-sound acoustic delay (`distance / 343 m/s`) so 35m Kwitis shells flash before the boom hits!
 * - Distance air-absorption low-pass filtering + pooled HRTF 3D spatialization
 * - Master DynamicsCompressorNode + soft-clip WaveShaper ceiling so 30 simultaneous midnight bangs
 *   punch like a real microphone recording without digital clipping.
 */
export class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private earDuckFilter: BiquadFilterNode | null = null;
  private alleyConvolver: ConvolverNode | null = null;
  private reverbGain: GainNode | null = null;

  private whiteNoiseBuf: AudioBuffer | null = null;
  private pinkNoiseBuf: AudioBuffer | null = null;

  private volume = 0.8;
  private activeHrtfVoices = 0;

  // Continuous loop handles for handheld Luces & placed Fountains
  private continuousLoops = new Map<
    number,
    { src: AudioBufferSourceNode; gain: GainNode; panner: PannerNode; filter: BiquadFilterNode }
  >();
  private nextLoopId = 1;

  public unlock(): void {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtx();
      this.setupMasterGraph(this.ctx);
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  public setMasterVolume(vol01: number): void {
    this.volume = Math.max(0, Math.min(1, vol01));
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.03);
    }
  }

  public syncListener(camera: THREE.Camera): void {
    if (!this.ctx) return;
    const l = this.ctx.listener;
    const pos = camera.position;
    const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(camera.quaternion);

    const t = this.ctx.currentTime;
    if (l.positionX) {
      l.positionX.setValueAtTime(pos.x, t);
      l.positionY.setValueAtTime(pos.y, t);
      l.positionZ.setValueAtTime(pos.z, t);
      l.forwardX.setValueAtTime(fwd.x, t);
      l.forwardY.setValueAtTime(fwd.y, t);
      l.forwardZ.setValueAtTime(fwd.z, t);
      l.upX.setValueAtTime(up.x, t);
      l.upY.setValueAtTime(up.y, t);
      l.upZ.setValueAtTime(up.z, t);
    } else {
      l.setPosition(pos.x, pos.y, pos.z);
      l.setOrientation(fwd.x, fwd.y, fwd.z, up.x, up.y, up.z);
    }

    // Release ear-duck filter back to 20kHz automatically if recovered
    if (this.earDuckFilter && this.earDuckFilter.frequency.value < 19500) {
      // Handled smoothly via exponentialRampToValueAtTime when triggered
    }
  }

  public playUiTick(): void {
    if (!this.ctx || !this.earDuckFilter) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(1650, now);
    osc.frequency.exponentialRampToValueAtTime(780, now + 0.018);
    g.gain.setValueAtTime(0.08, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.02);
    osc.connect(g).connect(this.earDuckFilter);
    osc.start(now);
    osc.stop(now + 0.022);
  }

  public playFuseIgnite(pos: THREE.Vector3): void {
    if (!this.ctx || !this.whiteNoiseBuf || !this.earDuckFilter) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.whiteNoiseBuf;

    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(4800, now);
    bp.Q.value = 1.6;

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.18, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.24);

    const panner = this.createPanner(pos, false);
    src.connect(bp).connect(g).connect(panner).connect(this.earDuckFilter);
    src.start(now, Math.random() * 1.2, 0.25);
  }

  public playBottleClink(pos: THREE.Vector3): void {
    if (!this.ctx || !this.earDuckFilter) return;
    const now = this.ctx.currentTime;
    const panner = this.createPanner(pos, false);
    const freqs = [2340, 3610];
    for (const f of freqs) {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f * (0.97 + Math.random() * 0.06), now);
      g.gain.setValueAtTime(0.09, now);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.11);
      osc.connect(g).connect(panner);
      osc.start(now);
      osc.stop(now + 0.12);
    }
    panner.connect(this.earDuckFilter);
  }

  /**
   * Plays Kwitis deep bamboo-stick whoosh OR Baby Rocket piercing whistle screech ("Pweeeet!").
   */
  public playRocketLaunch(pos: THREE.Vector3, kind: 'kwitis' | 'baby_rocket'): void {
    if (!this.ctx || !this.pinkNoiseBuf || !this.earDuckFilter || !this.reverbGain) return;
    const now = this.ctx.currentTime;
    const panner = this.createPanner(pos, true);

    if (kind === 'baby_rocket') {
      // Piercing potassium-benzoate whistle shriek!
      const dur = 0.72 + Math.random() * 0.18;
      const osc = this.ctx.createOscillator();
      const osc2 = this.ctx.createOscillator();
      osc.type = 'sawtooth';
      osc2.type = 'sine';

      const baseF = 2450 + Math.random() * 350;
      osc.frequency.setValueAtTime(baseF, now);
      osc.frequency.exponentialRampToValueAtTime(baseF * 1.48, now + dur * 0.45);
      osc.frequency.exponentialRampToValueAtTime(baseF * 0.88, now + dur);

      osc2.frequency.setValueAtTime(baseF * 1.015, now);
      osc2.frequency.exponentialRampToValueAtTime(baseF * 1.5, now + dur * 0.45);

      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 3100;
      bp.Q.value = 4.5;

      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.24, now + 0.03);
      g.gain.exponentialRampToValueAtTime(0.001, now + dur);

      osc.connect(bp);
      osc2.connect(bp);
      bp.connect(g).connect(panner);
      panner.connect(this.earDuckFilter);
      panner.connect(this.reverbGain);

      osc.start(now);
      osc2.start(now);
      osc.stop(now + dur + 0.02);
      osc2.stop(now + dur + 0.02);
    } else {
      // Kwitis pressurized blackpowder chug + Doppler rising whoosh
      const dur = 1.45;
      const src = this.ctx.createBufferSource();
      src.buffer = this.pinkNoiseBuf;

      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(520, now);
      bp.frequency.exponentialRampToValueAtTime(1950, now + dur * 0.75);
      bp.Q.value = 1.8;

      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.01, now);
      g.gain.linearRampToValueAtTime(0.36, now + 0.14);
      g.gain.exponentialRampToValueAtTime(0.002, now + dur);

      src.connect(bp).connect(g).connect(panner);
      panner.connect(this.earDuckFilter);
      panner.connect(this.reverbGain);
      src.start(now, Math.random() * 0.5, dur);
    }
  }

  /**
   * Plays realistic firecracker explosion with speed-of-sound delay, randomized crack transient,
   * concussive sub-bass chest thump, and narrow concrete alley slapback echo.
   */
  public playExplosion(
    pos: THREE.Vector3,
    cameraPos: THREE.Vector3,
    kind: 'mild' | 'medium' | 'heavy' | 'aerial',
  ): void {
    if (!this.ctx || !this.whiteNoiseBuf || !this.pinkNoiseBuf || !this.earDuckFilter || !this.reverbGain) {
      return;
    }

    const dist = pos.distanceTo(cameraPos);
    const speedOfSoundDelay = Math.min(0.65, dist / 343.0);
    const startT = this.ctx.currentTime + speedOfSoundDelay;

    const useHrtf = kind === 'heavy' || kind === 'aerial' || this.activeHrtfVoices < 6;
    if (useHrtf) {
      this.activeHrtfVoices++;
      setTimeout(() => {
        this.activeHrtfVoices = Math.max(0, this.activeHrtfVoices - 1);
      }, 450);
    }

    const panner = this.createPanner(pos, useHrtf);

    // Distance air-absorption low-pass filter
    const airLp = this.ctx.createBiquadFilter();
    airLp.type = 'lowpass';
    const cutoff = Math.max(1600, 19500 - dist * 165);
    airLp.frequency.setValueAtTime(cutoff, startT);

    // 1. Sharp Paper-Tear / Flash-Powder Crack Transient (jittered ±16% so Sinturon never sounds robotic)
    const jitter = 0.84 + Math.random() * 0.32;
    const crackSrc = this.ctx.createBufferSource();
    crackSrc.buffer = this.whiteNoiseBuf;
    crackSrc.playbackRate.value = jitter;

    const crackFilter = this.ctx.createBiquadFilter();
    crackFilter.type = 'bandpass';
    const centerHz =
      kind === 'mild'
        ? 2400 * jitter
        : kind === 'medium'
          ? 1650 * jitter
          : kind === 'heavy'
            ? 1050 * jitter
            : 880 * jitter;
    crackFilter.frequency.setValueAtTime(centerHz, startT);
    crackFilter.Q.value = kind === 'mild' ? 1.4 : 0.85;

    const crackDur =
      kind === 'mild' ? 0.085 : kind === 'medium' ? 0.14 : kind === 'heavy' ? 0.28 : 0.42;
    const peakGain =
      kind === 'mild' ? 0.48 : kind === 'medium' ? 0.75 : kind === 'heavy' ? 1.18 : 1.05;

    const crackGain = this.ctx.createGain();
    crackGain.gain.setValueAtTime(peakGain, startT);
    crackGain.gain.exponentialRampToValueAtTime(0.001, startT + crackDur);

    crackSrc.connect(crackFilter).connect(crackGain).connect(airLp);
    crackSrc.start(startT, Math.random() * 1.2, crackDur + 0.02);

    // 2. Concussive Sub-Bass Chest Thump (Bawang / Kwitis Aerial / Triangulo)
    if (kind !== 'mild') {
      const thumpOsc = this.ctx.createOscillator();
      thumpOsc.type = 'sine';
      const startHz = kind === 'heavy' ? 148 : kind === 'aerial' ? 125 : 185;
      const endHz = kind === 'heavy' ? 36 : kind === 'aerial' ? 40 : 58;
      const thumpDur = kind === 'heavy' ? 0.22 : kind === 'aerial' ? 0.28 : 0.11;

      thumpOsc.frequency.setValueAtTime(startHz * jitter, startT);
      thumpOsc.frequency.exponentialRampToValueAtTime(endHz, startT + thumpDur);

      const thumpGain = this.ctx.createGain();
      thumpGain.gain.setValueAtTime(kind === 'heavy' ? 1.1 : 0.72, startT);
      thumpGain.gain.exponentialRampToValueAtTime(0.001, startT + thumpDur);

      thumpOsc.connect(thumpGain).connect(airLp);
      thumpOsc.start(startT);
      thumpOsc.stop(startT + thumpDur + 0.02);
    }

    airLp.connect(panner);
    panner.connect(this.earDuckFilter);

    // Concrete alley slapback & reverb send scales up with blast power & distance
    const wetSend = this.ctx.createGain();
    wetSend.gain.value =
      kind === 'heavy' ? 0.92 : kind === 'aerial' ? 1.1 : kind === 'medium' ? 0.55 : 0.32;
    panner.connect(wetSend).connect(this.reverbGain);

    // Close-range Bawang ear-protection ducking + brief subtle high-Q ring if < 3.2m!
    if (kind === 'heavy' && dist < 3.2) {
      const now = startT;
      this.earDuckFilter.frequency.cancelScheduledValues(now);
      this.earDuckFilter.frequency.setValueAtTime(1400, now);
      this.earDuckFilter.frequency.exponentialRampToValueAtTime(19800, now + 0.95);

      const ringOsc = this.ctx.createOscillator();
      const ringGain = this.ctx.createGain();
      ringOsc.type = 'sine';
      ringOsc.frequency.value = 5850;
      ringGain.gain.setValueAtTime(0.028 * (1 - dist / 3.4), now + 0.02);
      ringGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.85);
      ringOsc.connect(ringGain).connect(this.masterGain!);
      ringOsc.start(now + 0.02);
      ringOsc.stop(now + 0.88);
    }
  }

  /**
   * Starts a continuous spatial sizzle/roar loop for handheld Luces sparklers or erupting Fountains.
   */
  public startPyroSizzleLoop(
    pos: THREE.Vector3,
    mode: 'luces' | 'fountain',
  ): number {
    if (!this.ctx || !this.whiteNoiseBuf || !this.pinkNoiseBuf || !this.earDuckFilter) return -1;
    const id = this.nextLoopId++;
    const src = this.ctx.createBufferSource();
    src.buffer = mode === 'luces' ? this.whiteNoiseBuf : this.pinkNoiseBuf;
    src.loop = true;

    const filter = this.ctx.createBiquadFilter();
    filter.type = mode === 'luces' ? 'highpass' : 'bandpass';
    filter.frequency.value = mode === 'luces' ? 5400 : 1450;
    filter.Q.value = mode === 'luces' ? 0.9 : 1.1;

    const gain = this.ctx.createGain();
    gain.gain.value = mode === 'luces' ? 0.085 : 0.22;

    const panner = this.createPanner(pos, true);
    src.connect(filter).connect(gain).connect(panner).connect(this.earDuckFilter);
    src.start(this.ctx.currentTime, Math.random());

    this.continuousLoops.set(id, { src, gain, panner, filter });
    return id;
  }

  public updatePyroSizzleLoop(id: number, pos: THREE.Vector3, intensity01 = 1): void {
    const entry = this.continuousLoops.get(id);
    if (!entry || !this.ctx) return;
    const t = this.ctx.currentTime;
    entry.panner.positionX.setValueAtTime(pos.x, t);
    entry.panner.positionY.setValueAtTime(pos.y, t);
    entry.panner.positionZ.setValueAtTime(pos.z, t);
    // Add subtle crispy crackle flutter
    const base = entry.filter.type === 'highpass' ? 0.085 : 0.24;
    entry.gain.gain.setTargetAtTime(
      base * intensity01 * (0.78 + Math.random() * 0.44),
      t,
      0.025,
    );
  }

  public stopPyroSizzleLoop(id: number): void {
    const entry = this.continuousLoops.get(id);
    if (!entry || !this.ctx) return;
    try {
      entry.src.stop();
      entry.src.disconnect();
      entry.panner.disconnect();
    } catch {}
    this.continuousLoops.delete(id);
  }

  /**
   * Festive Filipino New Year plastic horn ("Torotot") sound from neighboring houses at midnight!
   */
  public playDistantTorotot(pos: THREE.Vector3): void {
    if (!this.ctx || !this.reverbGain || !this.earDuckFilter) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth';
    const base = 460 + Math.random() * 140;
    osc.frequency.setValueAtTime(base, now);
    osc.frequency.linearRampToValueAtTime(base * 1.06, now + 0.35);

    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1150;
    bp.Q.value = 2.6;

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.09, now + 0.04);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.42);

    const panner = this.createPanner(pos, false);
    osc.connect(bp).connect(g).connect(panner);
    panner.connect(this.reverbGain);
    panner.connect(this.earDuckFilter);
    osc.start(now);
    osc.stop(now + 0.45);
  }

  private createPanner(pos: THREE.Vector3, hrtf: boolean): PannerNode {
    const p = this.ctx!.createPanner();
    p.panningModel = hrtf ? 'HRTF' : 'equalpower';
    p.distanceModel = 'inverse';
    p.refDistance = 2.2;
    p.maxDistance = 160;
    p.rolloffFactor = 1.15;
    p.positionX.value = pos.x;
    p.positionY.value = pos.y;
    p.positionZ.value = pos.z;
    return p;
  }

  private setupMasterGraph(ctx: AudioContext): void {
    this.earDuckFilter = ctx.createBiquadFilter();
    this.earDuckFilter.type = 'lowpass';
    this.earDuckFilter.frequency.value = 19800;

    this.compressor = ctx.createDynamicsCompressor();
    this.compressor.threshold.value = -10;
    this.compressor.knee.value = 8;
    this.compressor.ratio.value = 12;
    this.compressor.attack.value = 0.0015;
    this.compressor.release.value = 0.16;

    // Soft-clip WaveShaper ceiling prevents harsh 0dBFS digital clipping during Sinturon chains
    const clipper = ctx.createWaveShaper();
    const curve = new Float32Array(1024);
    for (let i = 0; i < 1024; i++) {
      const x = (i / 512) - 1;
      curve[i] = Math.tanh(x * 1.35) / Math.tanh(1.35);
    }
    clipper.curve = curve;

    this.masterGain = ctx.createGain();
    this.masterGain.gain.value = this.volume;

    // Synthesize 2.2-second White & Pink Noise buffers
    const sr = ctx.sampleRate;
    const len = Math.floor(sr * 2.2);
    this.whiteNoiseBuf = ctx.createBuffer(1, len, sr);
    this.pinkNoiseBuf = ctx.createBuffer(1, len, sr);
    const wData = this.whiteNoiseBuf.getChannelData(0);
    const pData = this.pinkNoiseBuf.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      wData[i] = white;
      b0 = 0.99886 * b0 + white * 0.0555179;
      b1 = 0.99332 * b1 + white * 0.0750759;
      b2 = 0.96900 * b2 + white * 0.1538520;
      b3 = 0.86650 * b3 + white * 0.3104856;
      b4 = 0.55000 * b4 + white * 0.5329522;
      b5 = -0.7616 * b5 - white * 0.0168980;
      pData[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.11;
      b6 = white * 0.115926;
    }

    // Synthesize 1.65s Stereo Narrow Concrete Eskinita Alley Impulse Response (with 38ms & 68ms wall slapbacks!)
    const irLen = Math.floor(sr * 1.65);
    const irBuf = ctx.createBuffer(2, irLen, sr);
    for (let ch = 0; ch < 2; ch++) {
      const d = irBuf.getChannelData(ch);
      const slap1 = Math.floor(sr * (ch === 0 ? 0.036 : 0.041));
      const slap2 = Math.floor(sr * (ch === 0 ? 0.067 : 0.073));
      const slap3 = Math.floor(sr * 0.112);

      for (let i = 0; i < irLen; i++) {
        const t = i / sr;
        const env = Math.exp(-t * 3.85);
        d[i] = (Math.random() * 2 - 1) * env * 0.28;
      }
      if (slap1 < irLen) d[slap1] += 0.55;
      if (slap2 < irLen) d[slap2] -= 0.38;
      if (slap3 < irLen) d[slap3] += 0.22;
    }

    this.alleyConvolver = ctx.createConvolver();
    this.alleyConvolver.buffer = irBuf;

    this.reverbGain = ctx.createGain();
    this.reverbGain.gain.value = 0.48;

    this.reverbGain.connect(this.alleyConvolver).connect(this.earDuckFilter);
    this.earDuckFilter.connect(this.compressor).connect(clipper).connect(this.masterGain).connect(ctx.destination);
  }
}
