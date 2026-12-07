// Continuous wheel and wind noise follow speed. Passenger voices are a field recording.
const recording = new URL('../../assets/coaster/oziris.mp3', import.meta.url);
const clamp = (x, max = 1) => Math.max(0, Math.min(max, x));

export class CoasterSound {
  constructor(track) {
    const m = track.marks;
    this.cues = [
      { at: m.drop - 5, offset: 2.6, duration: 5.5, gain: 0.68 },
      { at: m.inverted - 13, offset: 8.4, duration: 5.7, gain: 0.76 },
      { at: m.galleryIn - 9, offset: 15.1, duration: 3.4, gain: 0.6 },
    ];
    this.marks = m;
    this.shots = new Set();
  }

  init() {
    const ctx = (this.ctx = new AudioContext());
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -11;
    limiter.ratio.value = 5;
    this.master = ctx.createGain();
    this.master.gain.value = 0;
    this.master.connect(limiter).connect(ctx.destination);
    const rate = ctx.sampleRate;
    const noise = ctx.createBuffer(1, rate * 2, rate);
    const data = noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = 2 * Math.random() - 1;
    const bed = (type, frequency, q) => {
      const source = ctx.createBufferSource(),
        filter = ctx.createBiquadFilter(),
        gain = ctx.createGain();
      source.buffer = noise;
      source.loop = true;
      filter.type = type;
      filter.frequency.value = frequency;
      filter.Q.value = q;
      gain.gain.value = 0;
      source.connect(filter).connect(gain).connect(this.master);
      source.start(0, Math.random());
      return { filter, gain };
    };
    this.wind = bed('lowpass', 900, 0.48);
    this.wheels = bed('bandpass', 130, 1.3);
    this.brake = bed('bandpass', 1900, 1.8);
    this.click = ctx.createBuffer(1, Math.ceil(rate * 0.1), rate);
    const click = this.click.getChannelData(0);
    for (let i = 0; i < click.length; i++) {
      const t = i / rate;
      click[i] =
        (Math.random() * 2 - 1) * 0.56 * Math.exp(-t * 176) +
        Math.exp(-t * 53) *
          (0.32 * Math.sin(t * 2 * Math.PI * 430) + 0.16 * Math.sin(t * 2 * Math.PI * 1147));
    }
  }

  loadVoices() {
    if (this.voices || this.loadingVoices) return;
    this.loadingVoices = true;
    const ctx = this.ctx;
    fetch(recording)
      .then((r) => {
        if (!r.ok) throw Error('Coaster audio HTTP ' + r.status);
        return r.arrayBuffer();
      })
      .then((b) => ctx.decodeAudioData(b))
      .then((buffer) => {
        this.voices = buffer;
      })
      .catch((e) => console.warn('Passenger audio unavailable', e))
      .finally(() => {
        this.loadingVoices = false;
      });
  }

  start(volume) {
    if (!this.ctx) {
      try {
        this.init();
      } catch (e) {
        this.ctx?.close().catch(() => {});
        this.ctx = null;
        console.warn('Coaster audio unavailable', e);
        return;
      }
    }
    this.loadVoices();
    this.playing = true;
    this.nextCue = 0;
    this.lastJoint = -1;
    this.lastMix = -1;
    this.master.gain.setValueAtTime(clamp(volume), this.ctx.currentTime);
    this.resume();
  }

  resume() {
    this.lastMix = -1;
    if (this.ctx && this.playing) this.ctx.resume().catch(() => {});
  }

  pause() {
    if (this.ctx) this.ctx.suspend().catch(() => {});
  }

  stop() {
    this.playing = false;
    if (!this.ctx) return;
    this.master.gain.cancelScheduledValues(this.ctx.currentTime);
    this.master.gain.value = 0;
    for (const source of this.shots) source.stop();
    this.shots.clear();
    for (const bed of [this.wind, this.wheels, this.brake]) {
      bed.gain.gain.cancelScheduledValues(this.ctx.currentTime);
      bed.gain.gain.value = 0;
    }
    this.pause();
  }

  sample(buffer, offset, duration, level, pitch = 1, fade = 0.13) {
    const ctx = this.ctx,
      now = ctx.currentTime;
    const source = ctx.createBufferSource(),
      gain = ctx.createGain();
    source.buffer = buffer;
    source.playbackRate.value = pitch;
    const end = duration / pitch;
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(level, now + Math.min(fade, end * 0.15));
    gain.gain.setValueAtTime(level, now + end - Math.min(fade * 3, end * 0.45));
    gain.gain.linearRampToValueAtTime(0, now + end);
    source.connect(gain).connect(this.master);
    this.shots.add(source);
    source.onended = () => {
      source.disconnect();
      gain.disconnect();
      this.shots.delete(source);
    };
    source.start(now, offset, duration);
  }

  update(distance, speed, volume) {
    if (!this.playing || this.ctx.state !== 'running') return;
    const m = this.marks,
      now = this.ctx.currentTime;
    while (this.nextCue < this.cues.length && distance >= this.cues[this.nextCue].at) {
      const cue = this.cues[this.nextCue++];
      if (this.voices && distance < cue.at + 8)
        this.sample(this.voices, cue.offset, cue.duration, cue.gain);
    }
    const chain = distance >= m.lift && distance < m.release;
    const joint = Math.floor(distance / (chain ? 0.64 : 8.3));
    if (joint !== this.lastJoint && speed > 1) {
      const tunnel = distance > m.galleryIn && distance < m.galleryOut;
      this.sample(
        this.click,
        0,
        this.click.duration,
        chain ? 0.25 : tunnel ? 0.2 : 0.105,
        chain ? 0.9 + (joint % 3) * 0.035 : 0.57 + (joint % 4) * 0.023,
        0.001,
      );
    }
    this.lastJoint = joint;
    if (now - this.lastMix < 0.045) return;
    this.lastMix = now;
    const wind = clamp(speed / 29);
    const tune = (p, v) => p.setTargetAtTime(v, now, 0.07);
    tune(this.master.gain, clamp(volume));
    tune(this.wind.gain.gain, 0.009 + 0.3 * wind * wind);
    tune(this.wind.filter.frequency, 310 + 1650 * wind);
    tune(this.wheels.gain.gain, 0.045 + 0.46 * wind);
    tune(this.wheels.filter.frequency, 38 + 6.2 * speed);
    tune(this.brake.gain.gain, distance > m.brakes ? 0.26 * clamp((speed - 5) / 17) : 0);
  }
}
