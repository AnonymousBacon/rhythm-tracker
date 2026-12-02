/**
 * Metronome – all sounds built with raw Web Audio API.
 *
 * Using Tone.js for immediate feedback adds ~100 ms of lookAhead latency.
 * Raw AudioContext schedules at currentTime with no artificial delay.
 */
export class Metronome {
  constructor({ getAudioContext }) {
    this.getAudioContext = getAudioContext;
    this._bpm = 92;
    this._nodes = new Set();
  }

  async ready() {
    // Resume the AudioContext (required after a user gesture in some browsers)
    const ctx = this.getAudioContext();
    if (ctx.state === "suspended") await ctx.resume();
  }

  setBpm(bpm) {
    this._bpm = bpm;
  }

  stop() {
    for (const node of this._nodes) {
      try {
        node.stop();
      } catch (_) {}
    }
    this._nodes.clear();
  }

  // ── Click (metronome beat) ─────────────────────────────────────────────────

  click({
    frequency = 760,
    duration = 0.055,
    volume = 0.42,
    sound = "wood",
    atTime = null,
  } = {}) {
    const ctx = this.getAudioContext();
    const now =
      atTime === null ? ctx.currentTime : Math.max(ctx.currentTime, atTime);

    if (sound === "cowbell") {
      this._cowbell(ctx, now, volume, duration);
    } else {
      this._beep(ctx, now, frequency, duration, volume, "square");
    }
  }

  // ── Demo note (exercise playback) ─────────────────────────────────────────

  demo({
    instrument = "piano",
    duration = 0.08,
    volume = 0.55,
    atTime = null,
  } = {}) {
    const ctx = this.getAudioContext();
    const now =
      atTime === null ? ctx.currentTime : Math.max(ctx.currentTime, atTime);

    switch (instrument) {
      case "click":
        this._beep(ctx, now, 1040, 0.05, volume, "square");
        break;
      case "bass":
        this._tone(ctx, now, 110, duration, volume, "sine", {
          attack: 0.005,
          decay: 0.18,
          sustain: 0.15,
        });
        break;
      case "guitar":
        this._pluck(ctx, now, 196, duration, volume);
        break;
      case "pad":
        this._tone(ctx, now, 329.63, duration, volume, "triangle", {
          attack: 0.06,
          decay: 0.12,
          sustain: 0.3,
        });
        break;
      default: // piano
        this._tone(ctx, now, 523.25, duration, volume, "triangle", {
          attack: 0.004,
          decay: 0.15,
          sustain: 0.06,
        });
    }
  }

  // ── Primitive builders ────────────────────────────────────────────────────

  /** Short beep with exponential decay (click/woodblock). */
  _beep(ctx, when, freq, dur, vol, type = "square") {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(vol * 0.45, when);
    gain.gain.exponentialRampToValueAtTime(0.0001, when + dur);
    osc.connect(gain).connect(ctx.destination);
    this._track(osc);
    osc.start(when);
    osc.stop(when + dur + 0.01);
  }

  /** Sustained tone with ADSR-like envelope. */
  _tone(
    ctx,
    when,
    freq,
    dur,
    vol,
    type,
    { attack = 0.005, decay = 0.1, sustain = 0.1 } = {},
  ) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    const peak = vol * 0.5;
    gain.gain.setValueAtTime(0.0001, when);
    gain.gain.exponentialRampToValueAtTime(peak, when + attack);
    gain.gain.exponentialRampToValueAtTime(
      Math.max(0.0001, peak * sustain),
      when + attack + decay,
    );
    gain.gain.exponentialRampToValueAtTime(0.0001, when + dur);
    osc.connect(gain).connect(ctx.destination);
    this._track(osc);
    osc.start(when);
    osc.stop(when + dur + 0.05);
  }

  /** Simplified Karplus-Strong pluck (guitar-like). */
  _pluck(ctx, when, freq, dur, vol) {
    const bufSize = Math.round(ctx.sampleRate / freq);
    const buffer = ctx.createBuffer(1, bufSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufSize; i++) data[i] = Math.random() * 2 - 1;

    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;

    const filter = ctx.createIIRFilter([0.5, 0.5], [1]);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(vol * 0.6, when);
    gain.gain.exponentialRampToValueAtTime(0.0001, when + dur);

    src.connect(filter).connect(gain).connect(ctx.destination);
    this._track(src);
    src.start(when);
    src.stop(when + dur + 0.05);
  }

  /** Cowbell-like two-oscillator metallic sound. */
  _cowbell(ctx, when, vol, dur) {
    [800, 540].forEach((freq) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "square";
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(vol * 0.3, when);
      gain.gain.exponentialRampToValueAtTime(0.0001, when + dur * 1.4);
      osc.connect(gain).connect(ctx.destination);
      this._track(osc);
      osc.start(when);
      osc.stop(when + dur * 1.5);
    });
  }

  _track(node) {
    this._nodes.add(node);
    node.addEventListener("ended", () => this._nodes.delete(node), {
      once: true,
    });
  }
}
