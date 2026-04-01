/* ============================================================
   SOUNDS — Ambient sound engine (Web Audio API, zero files)
   ============================================================ */

export const SoundEngine = {
  _ctx: null,
  _masterGain: null,
  _activeNodes: [],
  _currentPreset: 'none',
  _volume: 0.4,
  _running: false,

  init(preset, volume) {
    this._currentPreset = preset || 'none';
    this._volume = volume != null ? volume / 100 : 0.4;
  },

  setPreset(preset) {
    const wasRunning = this._running;
    if (wasRunning) this.stop();
    this._currentPreset = preset;
    if (wasRunning) this.start();
  },

  setVolume(vol) {
    this._volume = vol / 100;
    if (this._masterGain) this._masterGain.gain.setTargetAtTime(this._volume, this._ctx.currentTime, 0.1);
  },

  // Call once on any user gesture to satisfy Safari's AudioContext policy
  unlock() {
    if (this._ctx && this._ctx.state === 'suspended') {
      this._ctx.resume();
    }
  },

  start() {
    if (this._currentPreset === 'none') return;
    if (this._running) return;
    if (!this._ctx) {
      this._ctx = new (window.AudioContext || window.webkitAudioContext)();
    }
    // Safari requires resume() after a user gesture even on first create
    if (this._ctx.state === 'suspended') this._ctx.resume();

    this._masterGain = this._ctx.createGain();
    this._masterGain.gain.value = this._volume;
    this._masterGain.connect(this._ctx.destination);

    switch (this._currentPreset) {
      case 'rain':     this._startRain();     break;
      case 'deep_focus': this._startDeepFocus(); break;
      case 'cafe':     this._startCafe();     break;
      case 'forest':   this._startForest();   break;
    }
    this._running = true;
  },

  pause() {
    if (this._ctx) this._ctx.suspend();
  },

  stop() {
    this._running = false;
    this._activeNodes.forEach(n => { try { n.stop(); } catch {} });
    this._activeNodes = [];
    if (this._masterGain) { this._masterGain.disconnect(); this._masterGain = null; }
  },

  _noise(type = 'brown') {
    const bufferSize = this._ctx.sampleRate * 4;
    const buffer = this._ctx.createBuffer(1, bufferSize, this._ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    for (let i = 0; i < bufferSize; i++) {
      const white = Math.random() * 2 - 1;
      if (type === 'brown') {
        b0 = (b0 + (0.02 * white)) / 1.02;
        data[i] = b0 * 3.5;
      } else if (type === 'pink') {
        b0 = 0.99886 * b0 + white * 0.0555179;
        b1 = 0.99332 * b1 + white * 0.0750759;
        b2 = 0.96900 * b2 + white * 0.1538520;
        b3 = 0.86650 * b3 + white * 0.3104856;
        b4 = 0.55000 * b4 + white * 0.5329522;
        b5 = -0.7616 * b5 - white * 0.0168980;
        data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.11;
        b6 = white * 0.115926;
      } else {
        data[i] = white;
      }
    }
    const src = this._ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;
    return src;
  },

  _startRain() {
    const noise = this._noise('brown');
    const filter = this._ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 1200;
    filter.Q.value = 0.5;
    noise.connect(filter);
    filter.connect(this._masterGain);
    noise.start();
    this._activeNodes.push(noise);
  },

  _startDeepFocus() {
    const createBeat = (baseFreq, beatFreq) => {
      const merger = this._ctx.createChannelMerger(2);
      const splitter = this._ctx.createChannelSplitter(2);
      const oL = this._ctx.createOscillator();
      const oR = this._ctx.createOscillator();
      oL.frequency.value = baseFreq;
      oR.frequency.value = baseFreq + beatFreq;
      oL.type = 'sine';
      oR.type = 'sine';
      const gL = this._ctx.createGain(); gL.gain.value = 0.12;
      const gR = this._ctx.createGain(); gR.gain.value = 0.12;
      oL.connect(gL); oR.connect(gR);
      gL.connect(merger, 0, 0);
      gR.connect(merger, 0, 1);
      merger.connect(this._masterGain);
      oL.start(); oR.start();
      this._activeNodes.push(oL, oR);
    };
    createBeat(200, 40);

    // Sub-bass undertone
    const sub = this._ctx.createOscillator();
    sub.frequency.value = 55;
    sub.type = 'sine';
    const subGain = this._ctx.createGain(); subGain.gain.value = 0.06;
    sub.connect(subGain); subGain.connect(this._masterGain);
    sub.start();
    this._activeNodes.push(sub);
  },

  _startCafe() {
    // Layered bandpass noise with amplitude modulation
    [400, 1000, 2200].forEach((freq, i) => {
      const noise = this._noise('white');
      const bp = this._ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = freq;
      bp.Q.value = 0.8;
      const g = this._ctx.createGain();
      g.gain.value = 0.07;

      // Slow AM to simulate conversation ebb and flow
      const lfo = this._ctx.createOscillator();
      lfo.frequency.value = 0.07 + i * 0.04;
      const lfoGain = this._ctx.createGain();
      lfoGain.gain.value = 0.04;
      lfo.connect(lfoGain);
      lfoGain.connect(g.gain);
      lfo.start();

      noise.connect(bp); bp.connect(g); g.connect(this._masterGain);
      noise.start();
      this._activeNodes.push(noise, lfo);
    });
  },

  _startForest() {
    // Wind: high-passed noise with slow LFO
    const wind = this._noise('pink');
    const hp = this._ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 800;
    const windGain = this._ctx.createGain();
    windGain.gain.value = 0.15;
    const lfo = this._ctx.createOscillator();
    lfo.frequency.value = 0.08;
    const lfoGain = this._ctx.createGain();
    lfoGain.gain.value = 0.08;
    lfo.connect(lfoGain); lfoGain.connect(windGain.gain);
    wind.connect(hp); hp.connect(windGain); windGain.connect(this._masterGain);
    wind.start(); lfo.start();
    this._activeNodes.push(wind, lfo);

    // Occasional bird chirp
    this._scheduleChirps();
  },

  _scheduleChirps() {
    const chirp = () => {
      if (!this._running) return;
      const o = this._ctx.createOscillator();
      const g = this._ctx.createGain();
      o.type = 'sine';
      o.frequency.setValueAtTime(1200 + Math.random() * 400, this._ctx.currentTime);
      o.frequency.exponentialRampToValueAtTime(900 + Math.random() * 200, this._ctx.currentTime + 0.15);
      g.gain.setValueAtTime(0, this._ctx.currentTime);
      g.gain.linearRampToValueAtTime(0.08, this._ctx.currentTime + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, this._ctx.currentTime + 0.3);
      o.connect(g); g.connect(this._masterGain);
      o.start(); o.stop(this._ctx.currentTime + 0.35);
      this._activeNodes.push(o);
      setTimeout(chirp, 4000 + Math.random() * 12000);
    };
    setTimeout(chirp, 2000 + Math.random() * 5000);
  },
};
