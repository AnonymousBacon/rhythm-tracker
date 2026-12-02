export function beatMs(bpm) {
  return 60000 / Number(bpm || 92);
}

export function stepMs(bpm) {
  return beatMs(bpm) / 4;
}

export function exerciseSteps(bars) {
  return Number(bars || 2) * 16;
}

export function exerciseMs({ bpm, bars }) {
  return exerciseSteps(bars) * stepMs(bpm);
}
