// ── Microphone tap (AudioWorklet) ─────────────────────────────────────────────
// Runs on the audio thread, inside the metronome's AudioContext (micInput.js loads it there),
// so every sample it hands over is stamped on the same clock the clicks are scheduled on.
//
// It does as little as it can: a lowpass, every other sample kept (48 kHz -> 24 kHz is plenty
// for brass, and for a recording played back on the review), batched, stamped with the context
// time of the batch's first sample, and posted to the main thread. The analysis is NOT done
// here: this thread also renders the click, and a slow analysis frame on a phone would make
// the metronome stutter. Loaded by URL (see micInput.js), so it imports nothing.

class GlissoMicTap extends AudioWorkletProcessor {
  constructor(options) {
    super();
    const o = options?.processorOptions || {};
    this.batch = o.batch || 512;
    this.buf = new Float32Array(this.batch);
    this.fill = 0;
    this.t0 = 0;
    this.phase = 0;
    this.alive = true;
    // Two biquads (a 4th-order Butterworth) at 80% of the OUTPUT Nyquist, so what is thrown
    // away by keeping every other sample barely folds back into what is kept - brass has
    // little above 14 kHz to fold - while the recording keeps its top end for the review.
    const fc = (0.8 * (sampleRate / 2)) / 2;
    this.f1 = GlissoMicTap.lowpass(fc, sampleRate, 0.5412);
    this.f2 = GlissoMicTap.lowpass(fc, sampleRate, 1.3066);
    this.port.onmessage = (e) => {
      if (e.data === "stop") this.alive = false;
    };
  }

  static lowpass(fc, fs, q) {
    const w = (2 * Math.PI * fc) / fs,
      cos = Math.cos(w),
      alpha = Math.sin(w) / (2 * q),
      a0 = 1 + alpha;
    return {
      b0: (1 - cos) / 2 / a0,
      b1: (1 - cos) / a0,
      b2: (1 - cos) / 2 / a0,
      a1: (-2 * cos) / a0,
      a2: (1 - alpha) / a0,
      z1: 0,
      z2: 0,
    };
  }

  static step(f, x) {
    const y = f.b0 * x + f.z1;
    f.z1 = f.b1 * x - f.a1 * y + f.z2;
    f.z2 = f.b2 * x - f.a2 * y;
    return y;
  }

  process(inputs) {
    // An input with nothing flowing into it arrives with NO channels, not a silent one. It is
    // silence all the same, and posted as such: skipping it would leave a hole in the stream
    // that the analysis could only close by moving its clock - and every sound it had kept
    // would then be stamped at the wrong time.
    const ch = inputs[0]?.[0] || GlissoMicTap.SILENCE;
    {
      for (let i = 0; i < ch.length; i++) {
        const y = GlissoMicTap.step(this.f2, GlissoMicTap.step(this.f1, ch[i]));
        this.phase ^= 1;
        if (this.phase) continue;
        // The batch's clock: the context time of the input sample this one was taken from.
        if (this.fill === 0) this.t0 = currentTime + i / sampleRate;
        this.buf[this.fill++] = y;
        if (this.fill === this.batch) {
          const out = this.buf;
          this.port.postMessage({ t0: this.t0, samples: out }, [out.buffer]);
          this.buf = new Float32Array(this.batch);
          this.fill = 0;
        }
      }
    }
    return this.alive;
  }
}

GlissoMicTap.SILENCE = new Float32Array(128);

registerProcessor("glisso-mic-tap", GlissoMicTap);
