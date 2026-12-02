import { eventTargets } from "./exerciseModel.js";

export function analyzeHit({
  source,
  timestamp,
  responseStartedAt,
  pattern,
  stepMs,
  tolerance,
  velocity = 100,
  previousEvents = [],
  midi = null,
}) {
  const offsetMs = timestamp - responseStartedAt;
  const targets = eventTargets(pattern, stepMs);
  const target = targets.reduce((closest, note) => {
    const error = offsetMs - note.timeMs;
    return !closest || Math.abs(error) < Math.abs(closest.error)
      ? { note, error }
      : closest;
  }, null);
  if (!target) return null;

  const error = target.error;
  const alreadyTried = previousEvents.some(
    (event) => event.atStep === target.note.atStep,
  );
  const inTime = Math.abs(error) <= tolerance;
  const status = alreadyTried
    ? "extra"
    : inTime
      ? "hit"
      : error < 0
        ? "early"
        : "late";

  return {
    source,
    offsetMs,
    velocity,
    expectedMs: target.note.timeMs,
    atStep: target.note.atStep,
    error,
    scoreError:
      status === "extra"
        ? Math.max(Math.abs(error), tolerance + 1)
        : Math.abs(error),
    status,
    midi,
  };
}

export function findMissedNotes({
  timestamp,
  responseStartedAt,
  pattern,
  stepMs,
  tolerance,
  missGraceMs = 0,
  previousEvents = [],
}) {
  const offsetMs = timestamp - responseStartedAt;
  const targets = eventTargets(pattern, stepMs);

  return targets
    .filter(
      (note, index) =>
        offsetMs > missDeadlineMs(targets, index, tolerance, missGraceMs),
    )
    .filter(
      (note) => !previousEvents.some((event) => event.atStep === note.atStep),
    )
    .map((note) => ({
      source: "Sistema",
      offsetMs,
      velocity: 0,
      expectedMs: note.timeMs,
      atStep: note.atStep,
      error: tolerance + 1,
      scoreError: tolerance + 1,
      status: "miss",
    }));
}

function missDeadlineMs(targets, index, tolerance, missGraceMs) {
  const note = targets[index];
  const next = targets[index + 1];

  if (next) {
    return note.timeMs + (next.timeMs - note.timeMs) / 2;
  }

  return note.timeMs + tolerance + missGraceMs;
}

export function summarizePerformance(events) {
  const totalAbs = events.reduce(
    (sum, event) => sum + (event.scoreError ?? Math.abs(event.error)),
    0,
  );
  return {
    averageError: events.length ? Math.round(totalAbs / events.length) : null,
    hit: events.filter((event) => event.status === "hit").length,
    early: events.filter((event) => event.status === "early").length,
    late: events.filter((event) => event.status !== "hit").length,
    extra: events.filter((event) => event.status === "extra").length,
    miss: events.filter((event) => event.status === "miss").length,
  };
}
