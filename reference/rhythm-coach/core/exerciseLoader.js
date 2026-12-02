/**
 * exerciseLoader.js
 * Fetches and caches the exercise index, section manifests, and MIDI files.
 * Exposes a simple async API consumed by app.js.
 */

import { buildMethodExercisePattern } from "./methodPatternBuilder.js";
import { parseMidi } from "./midiParser.js";

const LEGACY_INDEX_PATH = "exercises/index.json";
const METHOD_INDEX_PATH = "exercises/methods/index.json";

// Simple in-memory caches
const _sectionCache = new Map(); // sectionId → section manifest object
const _patternCache = new Map(); // "sectionId/exerciseId" → pattern array

// ── Public API ────────────────────────────────────────────────────────────────

/**
 * Load the global index and all section manifests.
 * Returns:
 *   [{ id, title, description, exercises: [{id, title, file}] }, …]
 */
export async function loadIndex() {
  try {
    return await _loadMethodSections();
  } catch (err) {
    console.warn(
      "[exerciseLoader] Method catalog unavailable, falling back to legacy MIDI index.",
      err,
    );
  }

  const res = await fetch(LEGACY_INDEX_PATH);
  if (!res.ok)
    throw new Error(`Failed to load ${LEGACY_INDEX_PATH}: ${res.status}`);
  const entries = await res.json();

  const sections = await Promise.all(
    entries.map(({ id, path }) => _loadSection(id, path)),
  );
  return sections;
}

/**
 * Load and parse the MIDI for a specific exercise.
 * Returns parsed MIDI data (see midiParser.js for format).
 *
 * @param {string} sectionId
 * @param {{ id: string, file: string }} exercise
 */
export async function loadExercisePattern(sectionId, exercise) {
  const key =
    exercise.sourceType === "method"
      ? `${sectionId}/${exercise.id}/${exercise.defaultMeter || "4/4"}/${exercise.barCount || 32}`
      : `${sectionId}/${exercise.id}`;
  if (_patternCache.has(key)) return _patternCache.get(key);

  if (exercise.sourceType === "method") {
    const parsed = buildMethodExercisePattern(exercise, {
      meter: exercise.defaultMeter,
      bars: exercise.barCount || 32,
    });
    _patternCache.set(key, parsed);
    return parsed;
  }

  const midiPath = `exercises/${sectionId}/${exercise.file}`;
  const res = await fetch(midiPath);
  if (!res.ok) throw new Error(`Failed to load ${midiPath}: ${res.status}`);

  const buffer = await res.arrayBuffer();
  const parsed = parseMidi(buffer);
  _patternCache.set(key, parsed);
  return parsed;
}

/**
 * Parse a user-supplied MIDI File object.
 * Returns parsed MIDI data.
 *
 * @param {File} file
 */
export async function loadUserMidiFile(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        resolve(parseMidi(e.target.result));
      } catch (err) {
        reject(err);
      }
    };
    reader.onerror = () => reject(new Error("Could not read file"));
    reader.readAsArrayBuffer(file);
  });
}

// ── Private helpers ───────────────────────────────────────────────────────────

async function _loadSection(id, path) {
  if (_sectionCache.has(id)) return _sectionCache.get(id);

  const res = await fetch(path);
  if (!res.ok) throw new Error(`Failed to load ${path}: ${res.status}`);
  const manifest = await res.json();
  _sectionCache.set(id, manifest);
  return manifest;
}

async function _loadMethodSections() {
  const res = await fetch(METHOD_INDEX_PATH);
  if (!res.ok)
    throw new Error(`Failed to load ${METHOD_INDEX_PATH}: ${res.status}`);
  const catalog = await res.json();
  const methods = await Promise.all(
    catalog.methods.map(async (entry) => {
      const methodRes = await fetch(entry.path);
      if (!methodRes.ok)
        throw new Error(`Failed to load ${entry.path}: ${methodRes.status}`);
      return methodRes.json();
    }),
  );

  return methods.flatMap(methodToSections);
}

function methodToSections(method) {
  return method.chapters.map((chapter) => ({
    id: `${method.id}:${chapter.id}`,
    title: chapter.title,
    description: chapter.description,
    methodId: method.id,
    chapterId: chapter.id,
    chapterNumber: chapter.number,
    sourceType: "method",
    exercises: chapter.exercises.map((exercise) => ({
      ...exercise,
      id: exercise.id,
      title: exercise.title,
      description: exercise.description,
      methodId: method.id,
      methodTitle: method.title,
      chapterId: chapter.id,
      chapterTitle: chapter.title,
      sourceType: "method",
      defaultMeter: exercise.defaultMeter || method.defaultMeter || "4/4",
      meters: exercise.meters || method.availableMeters || ["4/4"],
      availableLengths: exercise.availableLengths ||
        method.availableLengths || [4, 8, 16, 32],
      barCount: exercise.barCount || method.defaultBarCount || 32,
    })),
  }));
}
