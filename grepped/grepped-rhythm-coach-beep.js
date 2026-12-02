// GREPPED from reference/rhythm-coach/io/metronome.js, lines 97-109 (Metronome._beep).
// Source: rhythm-coach.pages.dev, downloaded Nov 2026. The site states no license.
// Changes: the class method is now a plain exported function, and `this._track(osc)` is now
// `return osc`, so the caller can stop the sound early.

/** Short beep with exponential decay (click/woodblock). */
export function beep(ctx, when, freq, dur, vol, type = "square") {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.value = freq;
  gain.gain.setValueAtTime(vol * 0.45, when);
  gain.gain.exponentialRampToValueAtTime(0.0001, when + dur);
  osc.connect(gain).connect(ctx.destination);
  osc.start(when);
  osc.stop(when + dur + 0.01);
  return osc;
}
