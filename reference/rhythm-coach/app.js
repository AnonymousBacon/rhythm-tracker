import {
  analyzeHit,
  findMissedNotes,
  summarizePerformance,
} from "./core/analyzer.js";
import {
  loadExercisePattern,
  loadIndex,
  loadUserMidiFile,
} from "./core/exerciseLoader.js";
import { beatMs, stepMs } from "./core/timing.js";
import { AudioInput } from "./io/audioInput.js";
import { Metronome } from "./io/metronome.js";
import { MidiInput } from "./io/midiInput.js";
import {
  localizeSections,
  setupLanguageSelect,
  t,
  translateStaticDom,
} from "./i18n.js?v=20260516-audio-gain1";
import { getCurrentProfile } from "./services/authSession.js";
import {
  loadProgress,
  resetProgress,
  saveTrainingSession,
  summarizeProgress,
} from "./services/progressStore.js";
import { loadSettings, saveSettings } from "./services/settingsStore.js";
import {
  appendEvent,
  closeTakeSummary,
  els,
  hideInlineSummary,
  renderAudioDevices,
  renderExercises,
  renderMetrics,
  renderMidiDevices,
  renderMidiMessage,
  renderPerformanceChart,
  renderProgressSummary,
  renderSections,
  renderTakeSummary,
  setPill,
} from "./ui/dom.js?v=20260516-audio-gain1";
import { ScoreRenderer } from "./ui/scoreRenderer.js?v=20260516-audio-gain1";

// ── Renderer & metronome ──────────────────────────────────────────────────────

const renderer = new ScoreRenderer(els.abcContainer);
const metronome = new Metronome({ getAudioContext: ensureAudioContext });
const persistedSettings = loadSettings();
const RESPONSE_METRONOME_LEAD_MS = 20;
const MISS_CONFIRMATION_MS = 90;
const QUERY_PARAMS = new URLSearchParams(window.location.search);
const DEBUG_METRONOME_PULSE = QUERY_PARAMS.has("debugMetronome");
const CLICK_TEST_ENABLED =
  QUERY_PARAMS.has("click_test") &&
  ["", "1", "true", "yes", "on"].includes(
    (QUERY_PARAMS.get("click_test") || "").toLowerCase(),
  );
const INPUT_SOURCE_LABELS = {
  midi: "source.midi",
  audio: "source.audio",
  click: "source.click",
};

let studyPickerSnapshot = null;

// ── App state ─────────────────────────────────────────────────────────────────

const state = {
  sections: [], // full index from exerciseLoader
  currentSection: null, // { id, title, exercises }
  exercise: {
    title: "",
    description: "",
    pattern: [],
    isUserImport: false,
    timeSignature: { numerator: 4, denominator: 4 },
    stepsPerBar: 16,
    beatsPerBar: 4,
  },
  analyses: [],
  phase: "idle",
  phaseStartedAt: 0,
  responseStartedAt: 0,
  nextResponseStartedAt: 0,
  pendingEarlyHits: [],
  listening: false,
  loopIteration: 0,
  animationId: 0,
  timers: [],
  toastTimer: 0,
  audioContext: null,
  profile: getCurrentProfile(),
  progress: [],
  exerciseMeter: persistedSettings.exerciseMeter || "4/4",
  exerciseLength: Number(persistedSettings.exerciseLength) || 32,
  inputSource: CLICK_TEST_ENABLED
    ? "click"
    : persistedSettings.inputSource === "keyboard"
      ? "click"
      : persistedSettings.inputSource ||
        (persistedSettings.audioActive ? "audio" : "midi"),
  lastAutoScrollAt: 0,
  clickTest: {
    samples: [],
    loopIteration: 0,
    soundPreScheduled: false,
  },
};

// ── I/O ───────────────────────────────────────────────────────────────────────

const midiInput = new MidiInput({
  onHit: handleRawHit,
  onStatus: (kind, label) => setPill(els.midiStatus, kind, label),
  onLearned: (triggerLabel, trigger) => {
    els.learnBtn.textContent = t("input.midiLearn");
    els.learnedNote.textContent = t("input.trigger", { label: triggerLabel });
    saveSettings({
      learnedTrigger: trigger,
      learnedTriggerLabel: triggerLabel,
    });
  },
  onDevices: renderMidiDevices,
  onMessage: renderMidiMessage,
});

const audioInput = new AudioInput({
  getAudioContext: ensureAudioContext,
  getGainDb: () => Number(els.audioSensitivity.value),
  onHit: handleRawHit,
  onStatus: (kind, label) => setPill(els.audioStatus, kind, label),
  onDevices: renderAudioDevices,
  onLevel: renderAudioLevel,
});

// ── Settings helpers ──────────────────────────────────────────────────────────

function currentBpm() {
  return Number(els.bpmInput.value);
}

function exerciseData(overrides = {}) {
  return {
    timeSignature: overrides.timeSignature || { numerator: 4, denominator: 4 },
    stepsPerBar: overrides.stepsPerBar || 16,
    beatsPerBar:
      overrides.beatsPerBar || overrides.timeSignature?.numerator || 4,
  };
}

function currentStepsPerBar() {
  return state.exercise.stepsPerBar || 16;
}

function currentBeatsPerBar() {
  return (
    state.exercise.beatsPerBar || state.exercise.timeSignature?.numerator || 4
  );
}

function currentBeatDurationMs(bpm = currentBpm()) {
  const denominator = state.exercise.timeSignature?.denominator || 4;
  return beatMs(bpm) * (4 / denominator);
}

/** Total steps in the current pattern (in 16th-note units). */
function patternTotalSteps(pattern) {
  if (!pattern.length) return 16;
  const last = pattern[pattern.length - 1];
  return last.atStep + last.steps;
}

/** Duration of the current exercise in ms, at the current BPM. */
function patternDurationMs(pattern, bpm) {
  return stepMs(bpm) * patternTotalSteps(pattern);
}

/** Number of whole bars (4 beats) in the pattern. */
function patternBars(pattern, stepsPerBar = currentStepsPerBar()) {
  return Math.ceil(patternTotalSteps(pattern) / stepsPerBar);
}

function fullExerciseBars() {
  return Math.max(1, patternBars(state.exercise.pattern));
}

function loopRange() {
  const bars = fullExerciseBars();
  let start = Math.min(
    bars,
    Math.max(1, Number(els.loopStartInput.value) || 1),
  );
  let end = Math.min(
    bars,
    Math.max(1, Number(els.loopEndInput.value) || start),
  );

  if (end < start) end = start;
  return { start, end, bars };
}

function isLoopEnabled() {
  return els.loopEnabledInput.checked;
}

function canEditLoopRange() {
  return (state.phase === "idle" || state.phase === "done") && !state.listening;
}

function isTrainingActive() {
  return state.phase !== "idle" && state.phase !== "done" && !state.listening;
}

function activePattern() {
  if (!isLoopEnabled()) return state.exercise.pattern;

  const { start, end } = loopRange();
  return slicePatternByBars(state.exercise.pattern, start, end);
}

function activeStartStep() {
  if (!isLoopEnabled()) return 0;
  return (loopRange().start - 1) * currentStepsPerBar();
}

function activeEndStep() {
  if (!isLoopEnabled()) return patternTotalSteps(state.exercise.pattern);
  return loopRange().end * currentStepsPerBar();
}

function slicePatternByBars(pattern, startBar, endBar) {
  const stepsPerBar = currentStepsPerBar();
  const startStep = (startBar - 1) * stepsPerBar;
  const endStep = endBar * stepsPerBar;
  const sliced = [];
  let cursor = 0;

  pattern.forEach((entry) => {
    const entryStart = entry.atStep;
    const entryEnd = entry.atStep + entry.steps;
    if (entryStart < startStep || entryStart >= endStep) return;

    const clippedEnd = Math.min(entryEnd, endStep);
    const steps = clippedEnd - entryStart;
    if (steps <= 0) return;

    const atStep = entryStart - startStep;
    if (atStep > cursor) {
      sliced.push({
        atStep: cursor,
        steps: atStep - cursor,
        rest: true,
        label: "",
        figureId: "r",
      });
    }

    sliced.push({ ...entry, atStep, steps });
    cursor = atStep + steps;
  });

  const totalSteps = Math.max(stepsPerBar, endStep - startStep);
  if (cursor < totalSteps) {
    sliced.push({
      atStep: cursor,
      steps: totalSteps - cursor,
      rest: true,
      label: "",
      figureId: "r",
    });
  }

  return sliced.length ? sliced : pattern;
}

function syncLoopControls() {
  const bars = fullExerciseBars();
  els.loopStartInput.max = String(bars);
  els.loopEndInput.max = String(bars);

  const { start, end } = loopRange();
  els.loopStartInput.value = String(start);
  els.loopEndInput.value = String(end);
  els.loopSummary.textContent = isLoopEnabled()
    ? t("loop.range", { start, end })
    : t("loop.full");
}

function setLoopRange(start, end = start) {
  if (els.loopEnabledInput.checked && arguments.length === 1) {
    const current = loopRange();
    if (current.start === current.end && start !== current.start) {
      end = Math.max(start, current.start);
      start = Math.min(start, current.start);
    }
  }
  els.loopEnabledInput.checked = true;
  els.loopStartInput.value = String(start);
  els.loopEndInput.value = String(end);
  handleLoopControlsChange();
}

function handleLoopControlsChange() {
  if (state.phase !== "idle" && state.phase !== "done") stopExercise();
  syncLoopControls();
  resetPerformance();
  persistUiSettings();
  draw();
}

// ── Exercise loading ──────────────────────────────────────────────────────────

/**
 * Populate the section <select>, then load the first (or persisted) section.
 */
async function initExerciseLibrary() {
  try {
    state.sections = localizeSections(await loadIndex());
    renderSections(state.sections);

    // Restore persisted selection
    const savedSection = persistedSettings.sectionId;
    if (savedSection && state.sections.find((s) => s.id === savedSection)) {
      els.sectionInput.value = savedSection;
    }

    await onSectionChange(/* restoreExercise= */ true);
  } catch (err) {
    console.error("[exerciseLoader] Failed to load index:", err);
    els.sectionInput.innerHTML = `<option value="">${t("error.loadExercises")}</option>`;
  }
}

/**
 * Called when the section select changes.
 * @param {boolean} restoreExercise  Try to restore the persisted exerciseId.
 */
async function onSectionChange(restoreExercise = false) {
  const sectionId = els.sectionInput.value;
  state.currentSection = state.sections.find((s) => s.id === sectionId) || null;
  if (!state.currentSection) return;

  renderExercises(state.currentSection.exercises);

  if (restoreExercise) {
    const savedExercise = persistedSettings.exerciseId;
    if (
      savedExercise &&
      state.currentSection.exercises.find((e) => e.id === savedExercise)
    ) {
      els.exerciseInput.value = savedExercise;
    }
  }

  await onExerciseChange();
}

/** Called when the exercise select changes. */
async function onExerciseChange() {
  if (!state.currentSection) return;
  const exerciseId = els.exerciseInput.value;
  const exerciseMeta = state.currentSection.exercises.find(
    (e) => e.id === exerciseId,
  );
  if (!exerciseMeta) return;

  try {
    const selectedMeter = supportedExerciseMeter(
      exerciseMeta,
      state.exerciseMeter,
    );
    const selectedLength = supportedExerciseLength(
      exerciseMeta,
      state.exerciseLength,
    );
    state.exerciseMeter = selectedMeter;
    state.exerciseLength = selectedLength;
    const parsed = await loadExercisePattern(state.currentSection.id, {
      ...exerciseMeta,
      defaultMeter: selectedMeter,
      barCount: selectedLength,
    });
    state.exercise = {
      title: exerciseMeta.title,
      description: state.currentSection.description,
      pattern: parsed.pattern,
      isUserImport: false,
      ...exerciseData(parsed),
    };
    setImportedMidiFile("");
    syncLoopControls();
    syncStudyDisplay();
    syncMeterButtons();
    syncLengthButtons();
    persistUiSettings();
    resetPerformance();
    draw();
  } catch (err) {
    console.error("[exerciseLoader] Failed to load exercise:", err);
  }
}

function currentExerciseMeta() {
  if (!state.currentSection) return null;
  return (
    state.currentSection.exercises.find(
      (exercise) => exercise.id === els.exerciseInput.value,
    ) || null
  );
}

function supportedExerciseMeter(exercise, requestedMeter) {
  const meters = exercise?.meters?.length
    ? exercise.meters
    : [requestedMeter || "4/4"];
  if (meters.includes(requestedMeter)) return requestedMeter;
  if (meters.includes(exercise?.defaultMeter)) return exercise.defaultMeter;
  if (meters.includes("4/4")) return "4/4";
  return meters[0] || "4/4";
}

function supportedExerciseLength(exercise, requestedLength) {
  const lengths = exercise?.availableLengths?.length
    ? exercise.availableLengths.map(Number)
    : [4, 8, 16, 32];
  const normalized = Number(requestedLength) || 32;
  if (lengths.includes(normalized)) return normalized;
  if (lengths.includes(32)) return 32;
  return lengths[0] || 32;
}

function syncStudyDisplay() {
  const meter = state.exercise?.timeSignature
    ? `${state.exercise.timeSignature.numerator}/${state.exercise.timeSignature.denominator}`
    : state.exerciseMeter;
  if (els.currentStudyMeta) {
    const sectionTitle = state.currentSection?.title || t("label.section");
    els.currentStudyMeta.textContent = `${sectionTitle} · ${meter} · ${t("label.barCount", { count: state.exerciseLength })}`;
  }
  if (els.currentStudyTitle) {
    els.currentStudyTitle.textContent =
      state.exercise.title || currentExerciseMeta()?.title || "--";
  }
}

function syncMeterButtons() {
  const exercise = currentExerciseMeta();
  const meters = exercise?.meters?.length
    ? exercise.meters
    : [state.exerciseMeter];
  els.studyMeterButtons.forEach((button) => {
    const meter = button.dataset.studyMeter;
    const isSupported = meters.includes(meter);
    button.disabled = !isSupported;
    button.classList.toggle("active", meter === state.exerciseMeter);
  });
}

function syncLengthButtons() {
  const exercise = currentExerciseMeta();
  const lengths = exercise?.availableLengths?.length
    ? exercise.availableLengths.map(Number)
    : [4, 8, 16, 32];
  els.studyLengthButtons.forEach((button) => {
    const length = Number(button.dataset.studyLength);
    const isSupported = lengths.includes(length);
    button.disabled = !isSupported;
    button.classList.toggle("active", length === state.exerciseLength);
  });
}

function openStudyPicker() {
  studyPickerSnapshot = {
    sectionId: els.sectionInput.value,
    exerciseId: els.exerciseInput.value,
    meter: state.exerciseMeter,
    length: state.exerciseLength,
  };
  syncMeterButtons();
  syncLengthButtons();
  els.studyPickerModal.hidden = false;
}

function closeStudyPicker() {
  els.studyPickerModal.hidden = true;
}

async function cancelStudyPicker() {
  if (studyPickerSnapshot) {
    state.exerciseMeter = studyPickerSnapshot.meter;
    state.exerciseLength = studyPickerSnapshot.length;
    els.sectionInput.value = studyPickerSnapshot.sectionId;
    state.currentSection =
      state.sections.find(
        (section) => section.id === studyPickerSnapshot.sectionId,
      ) || state.currentSection;
    if (state.currentSection) renderExercises(state.currentSection.exercises);
    els.exerciseInput.value = studyPickerSnapshot.exerciseId;
    await onExerciseChange();
  }
  closeStudyPicker();
}

/** Handle user importing their own MIDI file. */
async function onUserMidiImport(file) {
  try {
    const parsed = await loadUserMidiFile(file);
    state.exercise = {
      title: file.name.replace(/\.[^.]+$/, ""),
      description: t("import.userMidiDescription"),
      pattern: parsed.pattern,
      isUserImport: true,
      ...exerciseData(parsed),
    };
    setImportedMidiFile(file.name);
    syncLoopControls();
    syncStudyDisplay();
    persistUiSettings();
    resetPerformance();
    draw();
  } catch (err) {
    console.error("[midiParser] Failed to parse user MIDI:", err);
    alert(t("error.readMidi", { message: err.message }));
  }
}

// ── Playback ──────────────────────────────────────────────────────────────────

function playMidiFeedback() {
  if (!els.midiFeedbackInput.checked) return;
  metronome.demo({
    instrument: els.demoInstrumentSelect.value,
    duration: 0.12,
    volume: Number(els.demoVolumeInput.value),
  });
}

function resetPerformance() {
  state.analyses = [];
  state.loopIteration = 0;
  resetClickTest();
  if (els.timeReportRows) els.timeReportRows.innerHTML = "";
  renderMetrics(summarizePerformance(state.analyses));
  hideInlineSummary(state.exercise.title);
  renderCurrentPerformanceChart();
  closeTakeSummary();
}

function openTimeReport() {
  els.timeReportBackdrop.hidden = false;
  els.timeReportPanel.hidden = false;
}

function closeTimeReport() {
  els.timeReportBackdrop.hidden = true;
  els.timeReportPanel.hidden = true;
}

function setImportedMidiFile(name) {
  if (!els.importMidiChip) return;
  els.importMidiChip.hidden = !name;
  els.importMidiName.textContent = name || "";
}

async function clearImportedMidiFile() {
  els.importMidiInput.value = "";
  setImportedMidiFile("");
  await onExerciseChange();
}

function showTrainingToast(message, { count = "", timeout = 1800 } = {}) {
  if (!els.trainingToast) return;
  clearTimeout(state.toastTimer);
  els.toastCount.textContent = count === null ? "" : String(count);
  els.toastMessage.textContent = message;
  els.trainingToast.hidden = false;
  requestAnimationFrame(() => els.trainingToast.classList.add("is-visible"));
  if (timeout) {
    state.toastTimer = setTimeout(hideTrainingToast, timeout);
  }
}

function resetClickTest() {
  if (!CLICK_TEST_ENABLED) return;
  state.clickTest.samples = [];
  state.clickTest.loopIteration = 0;
  window.__clickTestResult = null;
}

function hideTrainingToast() {
  if (!els.trainingToast) return;
  clearTimeout(state.toastTimer);
  els.trainingToast.classList.remove("is-visible");
  state.toastTimer = setTimeout(() => {
    els.trainingToast.hidden = true;
  }, 180);
}

function updateTransportButtons() {
  const trainingActive = isTrainingActive();
  if (els.restartBtn) {
    els.restartBtn.hidden = !trainingActive;
    els.restartBtn.title = t("button.restart");
    els.restartBtn.setAttribute("aria-label", t("button.restart"));
  }
  els.startBtn.classList.toggle("is-stopping", trainingActive);
  els.startBtn.textContent = trainingActive ? "■" : "▶";
  els.startBtn.setAttribute(
    "aria-label",
    trainingActive ? t("button.stop") : t("button.start"),
  );
  els.startBtn.title = trainingActive ? t("button.stop") : t("button.start");

  const listenLabel = els.startDemoBtn.querySelector("[data-listen-label]");
  const listenIcon = els.startDemoBtn.querySelector(".listen-icon");
  els.startDemoBtn.classList.toggle("is-listening", state.listening);
  if (listenLabel)
    listenLabel.textContent = state.listening
      ? t("button.stopListening")
      : t("button.listen");
  if (listenIcon) listenIcon.textContent = state.listening ? "■" : "♬";
  els.startDemoBtn.setAttribute(
    "aria-label",
    state.listening ? t("button.stopListening") : t("button.listen"),
  );
  updateClickButton();
}

function updateClickButton() {
  if (!els.clickHitBtn) return;
  const exerciseActive =
    state.phase !== "idle" && state.phase !== "done" && !state.listening;
  const visible = exerciseActive && currentInputSource() === "click";
  els.clickHitBtn.hidden = !visible;
  els.clickHitBtn.textContent = clickButtonLabel();
  document.body.classList.toggle("click-hit-visible", visible);
}

function isDesktopPointer() {
  return window.matchMedia("(hover: hover) and (pointer: fine)").matches;
}

function clickButtonLabel() {
  return isDesktopPointer()
    ? t("button.clickHitDesktop")
    : t("button.clickHit");
}

function syncClickInputCopy() {
  if (els.clickHitBtn) els.clickHitBtn.textContent = clickButtonLabel();
  const hint = document.querySelector("[data-click-input-hint]");
  if (hint)
    hint.textContent = t(
      isDesktopPointer() ? "input.clickHintDesktop" : "input.clickHint",
    );
}

function visibleAnalyses() {
  if (!state.loopIteration) return state.analyses;
  return state.analyses.filter(
    (event) => event.loopIteration === state.loopIteration,
  );
}

function startExercise({ withDemo = false } = {}) {
  stopExercise();
  resetPerformance();
  warmClickTestAudio();

  const bpm = currentBpm();
  const pattern = activePattern();
  const looping = isLoopEnabled();
  const countMs = currentBeatsPerBar() * currentBeatDurationMs(bpm);
  const demoMs = patternDurationMs(pattern, bpm);
  const exerciseStartedAt = performance.now();
  const responseStartedAt =
    exerciseStartedAt + (withDemo ? countMs + demoMs + countMs : countMs);

  metronome.setBpm(bpm);
  state.nextResponseStartedAt = responseStartedAt;

  const ctx = ensureAudioContext();
  const audioT0 = ctx.currentTime + RESPONSE_METRONOME_LEAD_MS / 1000;

  if (withDemo) {
    // Pre-schedule all audio immediately on the Web Audio clock
    scheduleCount(audioT0, t("phase.countIn"));
    scheduleDemoClicks(stepMs(bpm), pattern, audioT0 + countMs / 1000);
    scheduleCount(audioT0 + (countMs + demoMs) / 1000, t("phase.prepare"));

    // setTimeout only for UI phase transitions
    setPhase(t("phase.countIn"), "count-in");
    schedule(countMs, () => setPhase(t("phase.demo"), "demo"));
    schedule(countMs + demoMs, () =>
      setPhase(t("phase.prepare"), "count-response"),
    );
    schedule(countMs + demoMs + countMs, () => {
      if (looping) {
        startResponseLoop(bpm, pattern, responseStartedAt);
      } else {
        beginResponse(bpm, pattern, null, responseStartedAt);
      }
    });
    if (!looping) {
      schedule(
        countMs + demoMs + countMs + demoMs + currentBeatDurationMs(bpm),
        finishExercise,
      );
    }
  } else {
    // Pre-schedule count-in audio immediately
    scheduleCount(audioT0, t("phase.countIn"));

    setPhase(t("phase.countIn"), "count-in");
    schedule(countMs, () => {
      if (looping) {
        startResponseLoop(bpm, pattern, responseStartedAt);
      } else {
        beginResponse(bpm, pattern, null, responseStartedAt);
      }
    });
    if (!looping) {
      schedule(countMs + demoMs + currentBeatDurationMs(bpm), finishExercise);
    }
  }

  animate();
  updateTransportButtons();
}

function stopExercise() {
  metronome.stop();
  renderer.stopCursor();
  state.timers.forEach((timer) => clearTimeout(timer));
  state.timers = [];
  state.listening = false;
  state.phase = "idle";
  state.phaseStartedAt = 0;
  state.responseStartedAt = 0;
  state.nextResponseStartedAt = 0;
  state.pendingEarlyHits = [];
  els.phaseLabel.textContent = t("status.ready");
  els.phaseHint.textContent = phaseHint("idle");
  els.countLabel.textContent = "--";
  els.stage.dataset.phase = "idle";
  cancelAnimationFrame(state.animationId);
  hideTrainingToast();
  draw();
  updateTransportButtons();
}

function startListening() {
  stopExercise();
  metronome.ready();
  const bpm = currentBpm();
  const pattern = activePattern();
  const demoMs = patternDurationMs(pattern, bpm);
  const looping = isLoopEnabled();

  metronome.setBpm(bpm);
  state.listening = true;
  const run = () => {
    if (!state.listening) return;
    setPhase(t("phase.demo"), "demo");
    const ctx = ensureAudioContext();
    const audioStartTime = ctx.currentTime + RESPONSE_METRONOME_LEAD_MS / 1000;
    if (els.listenMetronomeInput.checked) {
      scheduleMetronomeTrack(bpm, pattern, audioStartTime, {
        volumeScale: 0.78,
        debug: false,
      });
    }
    scheduleDemoClicks(stepMs(bpm), pattern, audioStartTime);
    schedule(
      looping ? demoMs : demoMs + currentBeatDurationMs(bpm),
      looping ? run : stopListening,
    );
  };
  run();
  animate();
  updateTransportButtons();
}

function stopListening() {
  metronome.stop();
  renderer.stopCursor();
  state.timers.forEach((timer) => clearTimeout(timer));
  state.timers = [];
  state.listening = false;
  state.phase = "idle";
  state.phaseStartedAt = 0;
  els.phaseLabel.textContent = t("status.ready");
  els.phaseHint.textContent = phaseHint("idle");
  els.countLabel.textContent = "--";
  els.stage.dataset.phase = "idle";
  cancelAnimationFrame(state.animationId);
  draw();
  updateTransportButtons();
}

function schedule(delay, callback) {
  const timer = setTimeout(callback, delay);
  state.timers.push(timer);
}

function setPhase(label, phase) {
  state.phase = phase;
  state.phaseStartedAt = performance.now();
  els.phaseLabel.textContent = label;
  els.phaseHint.textContent = phaseHint(phase);
  els.stage.dataset.phase = phase;
  updateTransportButtons();
}

function phaseHint(phase) {
  return (
    {
      idle: t("phase.idleHint"),
      "count-in": t("phase.countInHint"),
      demo: t("phase.demoHint"),
      "count-response": t("phase.prepareHint"),
      response: t("phase.responseHint"),
      done: t("phase.doneHint"),
    }[phase] || ""
  );
}

function beginResponse(
  bpm,
  pattern,
  loopIndex = null,
  startedAt = performance.now(),
) {
  setPhase(
    loopIndex
      ? t("phase.responseLoop", { count: loopIndex })
      : t("phase.response"),
    "response",
  );
  state.loopIteration = loopIndex || 0;
  state.nextResponseStartedAt = 0;
  state.clickTest.loopIteration = state.loopIteration;

  // Use performance.now() (actual fire time) instead of the projected `startedAt`,
  // which can be 20–60ms stale on mobile due to imprecise setTimeout.
  // Add the audio lead time + hardware output latency so responseStartedAt matches
  // when the user will actually hear the first beat.
  const ctx = ensureAudioContext();
  const outputLatencyMs = (ctx.outputLatency || 0) * 1000;
  const effectiveStartedAt =
    performance.now() + RESPONSE_METRONOME_LEAD_MS + outputLatencyMs;

  if (els.keepMetronomeInput.checked) {
    scheduleResponseMetronome(bpm, pattern);
  }

  state.responseStartedAt = effectiveStartedAt;
  state.phaseStartedAt = effectiveStartedAt; // keep cursor in sync with audio anchor
  scheduleClickTestHits(bpm, pattern, effectiveStartedAt);
  flushPendingEarlyHits();
}

function startResponseLoop(bpm, pattern, firstStartedAt = performance.now()) {
  let loopIndex = 0;
  const loopDurationMs = patternDurationMs(pattern, bpm);

  const runLoop = () => {
    if (state.phase === "idle") return;
    const startedAt = firstStartedAt + loopIndex * loopDurationMs;
    if (loopIndex > 0) {
      recordMissedNotes(
        state.responseStartedAt +
          loopDurationMs +
          Number(els.toleranceInput.value) +
          MISS_CONFIRMATION_MS +
          1,
      );
    }
    loopIndex += 1;
    beginResponse(bpm, pattern, loopIndex, startedAt);
    state.nextResponseStartedAt = startedAt + loopDurationMs;
    els.countLabel.textContent = `Loop ${loopIndex}`;
    renderMetrics(summarizePerformance(visibleAnalyses()));
    draw();
    schedule(loopDurationMs, runLoop);
  };

  runLoop();
}

function scheduleCount(audioStartTime, label) {
  const ctx = ensureAudioContext();
  const bpm = currentBpm();
  const beats = currentBeatsPerBar();
  const beatDurationMs = currentBeatDurationMs(bpm);
  const beatDurationS = beatDurationMs / 1000;

  for (let i = 0; i < beats; i++) {
    const atTime = audioStartTime + i * beatDurationS;
    metronome.click({
      frequency: i === 0 ? 880 : 660,
      duration: 0.06,
      volume: Number(els.clickVolumeInput.value),
      sound: els.clickSoundSelect.value,
      atTime,
    });
    const uiDelayMs = Math.max(0, (atTime - ctx.currentTime) * 1000);
    schedule(uiDelayMs, () => {
      els.phaseLabel.textContent = label;
      const remaining = beats - i;
      els.countLabel.textContent = String(remaining);
      showTrainingToast(label, {
        count: remaining,
        timeout: beatDurationMs + 240,
      });
    });
  }
}

function scheduleResponseMetronome(bpm, pattern) {
  const ctx = ensureAudioContext();
  const startAt = ctx.currentTime + RESPONSE_METRONOME_LEAD_MS / 1000;
  scheduleMetronomeTrack(bpm, pattern, startAt, { debug: true });
  return audioTimeToPerformanceMs(ctx, startAt);
}

function scheduleMetronomeTrack(
  bpm,
  pattern,
  startAt,
  { volumeScale = 1, debug = false } = {},
) {
  const totalBeats = patternBars(pattern) * currentBeatsPerBar();
  const ctx = ensureAudioContext();
  const beatDurationMs = currentBeatDurationMs(bpm);
  const beatsPerBar = currentBeatsPerBar();
  if (debug)
    logMetronomeSchedule({ ctx, startAt, beatDurationMs, totalBeats, bpm });
  for (let beat = 0; beat < totalBeats; beat++) {
    const atTime = startAt + (beat * beatDurationMs) / 1000;
    metronome.click({
      frequency: beat % beatsPerBar === 0 ? 880 : 660,
      duration: 0.055,
      volume: Number(els.clickVolumeInput.value) * volumeScale,
      sound: els.clickSoundSelect.value,
      atTime,
    });
    if (debug)
      scheduleMetronomePulseLog({ ctx, beat, atTime, beatDurationMs, startAt });
  }
}

function logMetronomeSchedule({
  ctx,
  startAt,
  beatDurationMs,
  totalBeats,
  bpm,
}) {
  if (!DEBUG_METRONOME_PULSE) return;
  console.groupCollapsed(
    `[metronome] response schedule · bpm=${bpm} · beats=${totalBeats} · interval=${beatDurationMs.toFixed(2)}ms`,
  );
  console.log({
    currentAudioTime: Number(ctx.currentTime.toFixed(6)),
    firstBeatAudioTime: Number(startAt.toFixed(6)),
    firstBeatPerformanceMs: Math.round(audioTimeToPerformanceMs(ctx, startAt)),
    baseLatencyMs:
      typeof ctx.baseLatency === "number"
        ? Math.round(ctx.baseLatency * 1000)
        : null,
    outputLatencyMs:
      typeof ctx.outputLatency === "number"
        ? Math.round(ctx.outputLatency * 1000)
        : null,
  });
  console.groupEnd();
}

function scheduleMetronomePulseLog({
  ctx,
  beat,
  atTime,
  beatDurationMs,
  startAt,
}) {
  if (!DEBUG_METRONOME_PULSE) return;
  const plannedPerformanceMs = audioTimeToPerformanceMs(ctx, atTime);
  const delay = Math.max(0, plannedPerformanceMs - performance.now());

  schedule(delay, () => {
    const actualPerformanceMs = performance.now();
    const plannedElapsedMs = (atTime - startAt) * 1000;
    console.log(
      `[metronome] beat=${beat + 1}` +
        ` planned=${Math.round(plannedElapsedMs)}ms` +
        ` interval=${beatDurationMs.toFixed(2)}ms` +
        ` actual=${Math.round(actualPerformanceMs - audioTimeToPerformanceMs(ctx, startAt))}ms` +
        ` drift=${Math.round(actualPerformanceMs - plannedPerformanceMs)}ms`,
    );
  });
}

function audioTimeToPerformanceMs(ctx, audioTime) {
  const timestamp = ctx.getOutputTimestamp?.();
  if (
    timestamp &&
    Number.isFinite(timestamp.contextTime) &&
    Number.isFinite(timestamp.performanceTime)
  ) {
    return (
      timestamp.performanceTime + (audioTime - timestamp.contextTime) * 1000
    );
  }

  return performance.now() + Math.max(0, (audioTime - ctx.currentTime) * 1000);
}

function scheduleDemoClicks(
  stepDurationMs,
  pattern = activePattern(),
  audioStartTime,
) {
  const ctx = ensureAudioContext();
  const stepDurationS = stepDurationMs / 1000;
  if (audioStartTime === undefined)
    audioStartTime = ctx.currentTime + RESPONSE_METRONOME_LEAD_MS / 1000;
  pattern.forEach((note) => {
    if (note.rest) return;
    const atTime = audioStartTime + note.atStep * stepDurationS;
    metronome.demo({
      instrument: els.demoInstrumentSelect.value,
      duration: Math.min(0.18, (note.steps * stepDurationMs) / 1000),
      volume: Number(els.demoVolumeInput.value),
      atTime,
    });
  });
}

function ensureAudioContext() {
  if (!state.audioContext) {
    state.audioContext = new AudioContext({ latencyHint: "interactive" });
  }
  if (state.audioContext.state === "suspended") {
    state.audioContext.resume();
  }
  return state.audioContext;
}

function warmClickTestAudio() {
  const ctx = ensureAudioContext();
  if (!CLICK_TEST_ENABLED) return;

  // Mobile browsers only allow resume from a trusted user gesture; startExercise
  // runs inside the Play button gesture, before the synthetic click hits start.
  if (ctx.state === "suspended") {
    ctx.resume().catch(() => {});
  }
}

function midiLatencyCompensationMs() {
  return Number(els.midiLatencyInput.value);
}

function setToggleButton(button, isActive, activeLabel, inactiveLabel) {
  button.textContent = isActive ? activeLabel : inactiveLabel;
  button.classList.toggle("activate", !isActive);
  button.classList.toggle("deactivate", isActive);
  button.setAttribute("aria-pressed", String(isActive));
}

function renderMidiToggle() {
  setToggleButton(
    els.midiBtn,
    Boolean(midiInput.access),
    t("input.deactivateMidi"),
    t("input.activateMidi"),
  );
}

function renderAudioToggle() {
  setToggleButton(
    els.audioBtn,
    Boolean(audioInput.stream),
    t("input.deactivateAudio"),
    t("input.activateAudio"),
  );
}

function syncAudioGainDisplay() {
  const gain = Number(els.audioSensitivity.value);
  if (els.audioGainValue)
    els.audioGainValue.textContent = `${gain > 0 ? "+" : ""}${gain} dB`;
}

function renderAudioLevel({ rms, db, state }) {
  if (els.audioLevelBar) {
    const width = Math.max(0, Math.min(100, Math.round(rms * 100)));
    els.audioLevelBar.style.width = `${width}%`;
    els.audioLevelBar.dataset.level = state;
  }

  if (els.audioLevelText) {
    const label = t(`meter.state.${state}`);
    const dbLabel = Number.isFinite(db) ? db.toFixed(1) : "-∞";
    els.audioLevelText.textContent = t("meter.level", {
      db: dbLabel,
      state: label,
    });
  }
}

function currentInputSource() {
  return state.inputSource;
}

function selectInputSource(source, { persist = true } = {}) {
  if (CLICK_TEST_ENABLED) {
    source = "click";
    persist = false;
  }

  state.inputSource = source;

  if (source !== "midi" && midiInput.access) {
    midiInput.stop();
    saveSettings({ midiActive: false });
    renderMidiToggle();
  }

  if (source !== "audio" && audioInput.stream) {
    audioInput.stop();
    saveSettings({ audioActive: false });
    renderAudioToggle();
  }

  syncInputSourceUi();
  if (persist) persistUiSettings();
}

function syncInputSourceUi() {
  const source = currentInputSource();
  const label = t(INPUT_SOURCE_LABELS[source] || "label.inputSource");

  els.sourceTabs.forEach((button) => {
    const active = button.dataset.source === source;
    button.classList.toggle("active", active);
    button.setAttribute("aria-pressed", String(active));
  });

  els.inputSettingsTitle.textContent = t("input.configure", { source: label });
  els.inputSettingsPanes.forEach((pane) => {
    pane.hidden = pane.dataset.settingsSource !== source;
  });
  if (els.railInputDisplay) els.railInputDisplay.textContent = label;
  updateClickButton();
}

function recordClickHit(event = null, { defer = false } = {}) {
  event?.preventDefault();
  const timestamp = event?.timeStamp || performance.now();
  const hit = {
    source: t("source.click"),
    timestamp,
    velocity: 100,
  };
  playClickTestButtonSound();
  recordClickTestActual(timestamp);

  if (defer) {
    window.setTimeout(() => handleRawHit(hit), 0);
    return;
  }

  handleRawHit(hit);
}

function setClickButtonPressed(pressed) {
  els.clickHitBtn.classList.toggle("is-pressed", pressed);
}

function pulseClickButton() {
  setClickButtonPressed(true);
  window.setTimeout(() => setClickButtonPressed(false), 80);
}

function playClickTestButtonSound() {
  if (!CLICK_TEST_ENABLED) return;
  if (currentInputSource() !== "click") return;

  // When the robot fires, the sound is already pre-scheduled at the exact metronome
  // beat audio time (in scheduleClickTestHits). Skip to avoid a duplicate/late sound.
  if (state.clickTest.soundPreScheduled) {
    state.clickTest.soundPreScheduled = false;
    return;
  }

  const ctx = ensureAudioContext();
  if (ctx.state === "suspended") {
    ctx
      .resume()
      .then(playClickTestButtonSound)
      .catch(() => {});
    return;
  }

  metronome.click({
    frequency: 1320,
    duration: 0.045,
    volume: Math.max(0.32, Number(els.clickVolumeInput.value)),
    sound: "wood",
  });
}

function scheduleClickTestHits(bpm, pattern, responseStartedAt) {
  if (
    !CLICK_TEST_ENABLED ||
    currentInputSource() !== "click" ||
    state.listening
  )
    return;

  const ctx = ensureAudioContext();
  const outputLatencyMs = (ctx.outputLatency || 0) * 1000;
  const stepDurationMs = stepMs(bpm);

  pattern.forEach((note) => {
    if (note.rest) return;
    const plannedAt = responseStartedAt + note.atStep * stepDurationMs;

    // Pre-schedule the button sound at the exact same audio time as the metronome beat.
    // plannedAt = performance.now() + LEAD + outputLatencyMs + step*stepMs  (from beginResponse)
    // so:  plannedAt - outputLatencyMs - performance.now()  =  LEAD + step*stepMs
    // which equals the audio offset used by scheduleResponseMetronome — so the two sounds align.
    const beatAudioTime =
      ctx.currentTime +
      (plannedAt - outputLatencyMs - performance.now()) / 1000;
    if (beatAudioTime > ctx.currentTime) {
      metronome.click({
        frequency: 1320,
        duration: 0.045,
        volume: Math.max(0.32, Number(els.clickVolumeInput.value)),
        sound: "wood",
        atTime: beatAudioTime,
      });
    }

    // Schedule the pointer event at plannedAt (simulates a human pressing when they hear the beat).
    const delay = Math.max(0, plannedAt - performance.now());
    schedule(delay, () =>
      triggerClickTestHit({ plannedAt, atStep: note.atStep }),
    );
  });
}

function triggerClickTestHit({ plannedAt, atStep }) {
  if (
    !CLICK_TEST_ENABLED ||
    currentInputSource() !== "click" ||
    state.phase !== "response"
  )
    return;

  state.clickTest.samples.push({
    loopIteration: state.clickTest.loopIteration,
    atStep,
    plannedAt,
    actualAt: null,
    dispatchDriftMs: null,
  });

  const pointerDown = createClickTestPointerEvent("pointerdown");
  const pointerUp = createClickTestPointerEvent("pointerup");
  if (!pointerDown || !pointerUp) return;

  state.clickTest.soundPreScheduled = true; // sound already queued in the audio graph
  els.clickHitBtn.dispatchEvent(pointerDown);
  window.setTimeout(() => {
    els.clickHitBtn.dispatchEvent(pointerUp);
  }, 90);
}

function createClickTestPointerEvent(type) {
  if (!window.PointerEvent) return null;
  return new PointerEvent(type, {
    bubbles: true,
    cancelable: true,
    pointerId: 1,
    pointerType: "touch",
    isPrimary: true,
    button: 0,
    buttons: type === "pointerdown" ? 1 : 0,
  });
}

function recordClickTestActual(actualAt) {
  if (!CLICK_TEST_ENABLED) return;
  const sample = state.clickTest.samples.find(
    (entry) => entry.actualAt === null,
  );
  if (!sample) return;
  sample.actualAt = actualAt;
  sample.dispatchDriftMs = Math.round(actualAt - sample.plannedAt);
}

function reportClickTestResult() {
  if (!CLICK_TEST_ENABLED) return;

  const samples = state.clickTest.samples.filter(
    (sample) => sample.actualAt !== null,
  );
  const analyzedClicks = state.analyses.filter(
    (event) => event.source === t("source.click") && event.status !== "miss",
  );
  const driftValues = samples.map((sample) => sample.dispatchDriftMs);
  const timingErrors = analyzedClicks.map((event) => Math.round(event.error));
  const averageDrift = averageRounded(driftValues);
  const averageTimingError = averageRounded(timingErrors);

  const result = {
    sampleCount: samples.length,
    averageDispatchDriftMs: averageDrift,
    averageAnalyzerErrorMs: averageTimingError,
    maxDispatchDriftMs: driftValues.length ? Math.max(...driftValues) : null,
    minDispatchDriftMs: driftValues.length ? Math.min(...driftValues) : null,
    samples: samples.map((sample, index) => ({
      note: index + 1,
      loop: sample.loopIteration || 0,
      atStep: sample.atStep,
      dispatchDriftMs: sample.dispatchDriftMs,
      analyzerErrorMs: timingErrors[index] ?? null,
    })),
  };

  window.__clickTestResult = result;
  console.info("[click_test] result", result);
  console.table(result.samples);
  showTrainingToast(`Click test: media ${averageTimingError ?? "--"} ms`, {
    count: samples.length,
    timeout: 6000,
  });
}

function averageRounded(values) {
  if (!values.length) return null;
  return Math.round(
    values.reduce((sum, value) => sum + value, 0) / values.length,
  );
}

function openInputSettings() {
  syncInputSourceUi();
  els.inputSettingsModal.hidden = false;
}

function closeInputSettings() {
  els.inputSettingsModal.hidden = true;
}

function openTempoSettings() {
  els.tempoSettingsModal.hidden = false;
}

function closeTempoSettings() {
  els.tempoSettingsModal.hidden = true;
}

function openAppSettings() {
  els.appSettingsModal.hidden = false;
}

function closeAppSettings() {
  els.appSettingsModal.hidden = true;
}

function resetSavedStats() {
  if (!window.confirm(t("settings.resetConfirm"))) return;
  state.progress = resetProgress(state.profile.id);
  renderProgressSummary(summarizeProgress(state.progress));
}

function handleRawHit({ source, timestamp, velocity, midi = null }) {
  if (source === "MIDI") playMidiFeedback();

  // Apply MIDI latency compensation (shifts the hit earlier or later)
  if (source === "MIDI") timestamp -= midiLatencyCompensationMs();

  if (queueEarlyResponseHit({ source, timestamp, velocity, midi })) return;
  recordResponseHit({ source, timestamp, velocity, midi });
}

function recordResponseHit({ source, timestamp, velocity, midi = null }) {
  if (state.phase !== "response") return;

  const bpm = currentBpm();
  const event = analyzeHit({
    source,
    timestamp,
    responseStartedAt: state.responseStartedAt,
    pattern: activePattern(),
    stepMs: stepMs(bpm),
    tolerance: Number(els.toleranceInput.value),
    velocity,
    previousEvents: visibleAnalyses(),
    midi,
  });

  if (!event) return;
  recordAnalysisEvent(event);
  recordMissedNotes(timestamp);
}

function queueEarlyResponseHit(hit) {
  if (state.listening || !state.nextResponseStartedAt) return false;
  if (!["count-in", "count-response", "response"].includes(state.phase))
    return false;

  const tolerance = Number(els.toleranceInput.value);
  const earlyByMs = state.nextResponseStartedAt - hit.timestamp;
  if (earlyByMs < 0 || earlyByMs > tolerance) return false;

  state.pendingEarlyHits.push(hit);
  return true;
}

function flushPendingEarlyHits() {
  if (!state.pendingEarlyHits.length) return;

  const tolerance = Number(els.toleranceInput.value);
  const hits = state.pendingEarlyHits.filter((hit) => {
    const error = hit.timestamp - state.responseStartedAt;
    return error >= -tolerance && error <= tolerance;
  });
  state.pendingEarlyHits = [];
  hits.forEach(recordResponseHit);
}

function recordAnalysisEvent(event) {
  event.loopIteration = state.loopIteration;
  event.displayAtStep = event.atStep + activeStartStep();
  state.analyses.push(event);
  appendEvent(event);
  renderMetrics(summarizePerformance(visibleAnalyses()));
  renderCurrentPerformanceChart();
  draw();
}

function recordMissedNotes(timestamp = performance.now()) {
  if (state.phase !== "response") return;

  const bpm = currentBpm();
  const missed = findMissedNotes({
    timestamp,
    responseStartedAt: state.responseStartedAt,
    pattern: activePattern(),
    stepMs: stepMs(bpm),
    tolerance: Number(els.toleranceInput.value),
    missGraceMs: MISS_CONFIRMATION_MS,
    previousEvents: visibleAnalyses(),
  });

  missed.forEach(recordAnalysisEvent);
}

function persistTrainingResult() {
  const summary = summarizePerformance(state.analyses);
  const pattern = activePattern();
  const { start, end } = loopRange();
  state.progress = saveTrainingSession(state.profile.id, {
    exerciseTitle: isLoopEnabled()
      ? `${state.exercise.title} (${t("loop.barsSuffix", { start, end })})`
      : state.exercise.title,
    sectionId: els.sectionInput.value,
    exerciseId: els.exerciseInput.value,
    bpm: currentBpm(),
    bars: patternBars(pattern),
    tolerance: Number(els.toleranceInput.value),
    averageError: summary.averageError,
    hit: summary.hit,
    early: summary.early,
    late: summary.late,
    eventCount: state.analyses.length,
  });
  renderProgressSummary(summarizeProgress(state.progress));
}

function finishExercise() {
  recordMissedNotes();
  setPhase(t("phase.done"), "done");
  els.countLabel.textContent = "OK";
  persistTrainingResult();
  renderCurrentPerformanceChart();
  showTakeSummary();
  reportClickTestResult();
}

function renderCurrentPerformanceChart() {
  renderPerformanceChart(visibleAnalyses(), {
    totalSteps: activeEndStep() - activeStartStep(),
    startStep: activeStartStep(),
    tolerance: Number(els.toleranceInput.value),
  });
}

function showTakeSummary() {
  const summary = detailedSummary(state.analyses);
  renderTakeSummary({
    title: state.exercise.title,
    score: performanceScore(summary),
    phrase: performancePhrase(summary),
    summary,
    hasNext: hasNextExercise(),
  });
}

function hasNextExercise() {
  if (!state.currentSection) return false;
  const index = state.currentSection.exercises.findIndex(
    (exercise) => exercise.id === els.exerciseInput.value,
  );
  return index >= 0 && index < state.currentSection.exercises.length - 1;
}

function repeatExercise() {
  closeTakeSummary();
  startExercise({ withDemo: false });
}

async function goToNextExercise() {
  if (!hasNextExercise()) return;
  const index = state.currentSection.exercises.findIndex(
    (exercise) => exercise.id === els.exerciseInput.value,
  );
  closeTakeSummary();
  els.exerciseInput.value = state.currentSection.exercises[index + 1].id;
  persistUiSettings();
  await onExerciseChange();
}

function detailedSummary(events) {
  const summary = summarizePerformance(events);
  const timedEvents = events.filter((event) =>
    ["hit", "early", "late"].includes(event.status),
  );
  const tolerance = Math.max(1, Number(els.toleranceInput.value));
  const offTimeEvents = events.filter((event) =>
    ["early", "late"].includes(event.status),
  );
  const signedAverage = timedEvents.length
    ? Math.round(
        timedEvents.reduce((sum, event) => sum + event.error, 0) /
          timedEvents.length,
      )
    : 0;
  const averageExcess = offTimeEvents.length
    ? offTimeEvents.reduce(
        (sum, event) => sum + Math.max(0, Math.abs(event.error) - tolerance),
        0,
      ) / offTimeEvents.length
    : 0;
  return {
    ...summary,
    lateOnly: events.filter((event) => event.status === "late").length,
    averageExcess,
    signedAverage,
    total: events.length,
  };
}

function performanceScore(summary) {
  if (!summary.total) return 0;
  const tolerance = Math.max(1, Number(els.toleranceInput.value));
  const eventScore = state.analyses.reduce((sum, event) => {
    if (event.status === "hit") return sum + 1;
    if (event.status === "miss") return sum;
    if (event.status === "extra") return sum + 0.25;

    const excess = Math.max(0, Math.abs(event.error) - tolerance);
    const timingCredit = Math.max(0.35, 0.8 - (excess / tolerance) * 0.25);
    return sum + timingCredit;
  }, 0);
  return Math.max(
    0,
    Math.min(100, Math.round((eventScore / summary.total) * 100)),
  );
}

function performancePhrase(summary) {
  const score = performanceScore(summary);
  if (score >= 96 && summary.miss === 0 && summary.extra === 0)
    return t("summary.phrasePerfect");
  if (summary.total && (summary.miss + summary.extra) / summary.total >= 0.35)
    return t("summary.phraseManyErrors");

  const tolerance = Math.max(1, Number(els.toleranceInput.value));
  if (summary.signedAverage < -tolerance * 0.25)
    return t("summary.phraseEarly");
  if (summary.signedAverage > tolerance * 0.25) return t("summary.phraseLate");
  if (score >= 82) return t("summary.phraseNearly");
  return t("summary.phrasePractice");
}

function animate() {
  recordMissedNotes();
  draw();
  state.animationId = requestAnimationFrame(animate);
}

function draw() {
  const bpm = currentBpm();
  const startStep = activeStartStep();
  let cursorAtStep =
    state.phase === "demo" || state.phase === "response"
      ? startStep +
        Math.floor(
          Math.max(0, performance.now() - state.phaseStartedAt) / stepMs(bpm),
        )
      : null;
  if (cursorAtStep !== null && isLoopEnabled()) {
    cursorAtStep = Math.min(cursorAtStep, activeEndStep() - 1);
  }
  renderer.draw({
    pattern: state.exercise.pattern,
    analyses: visibleAnalyses(),
    bpm,
    bars: fullExerciseBars(),
    exerciseMs: patternDurationMs(state.exercise.pattern, bpm),
    phase: state.phase,
    phaseStartedAt: state.phaseStartedAt,
    stepMs: stepMs(bpm),
    cursorAtStep,
    loopRange: isLoopEnabled() ? loopRange() : null,
    onMeasureClick: canEditLoopRange() ? setLoopRange : null,
    timeSignature: state.exercise.timeSignature,
    stepsPerBar: currentStepsPerBar(),
  });
  autoScrollToCursor(cursorAtStep);
}

function autoScrollToCursor(cursorAtStep) {
  if (cursorAtStep === null) return;
  const now = performance.now();
  if (now - state.lastAutoScrollAt < 450) return;
  const cursor = els.abcContainer.querySelector(".abc-cursor");
  if (!cursor) return;
  const rect = cursor.getBoundingClientRect();
  if (
    rect.top < window.innerHeight * 0.45 ||
    rect.bottom < window.innerHeight * 0.55
  )
    return;
  state.lastAutoScrollAt = now;
  cursor.scrollIntoView({
    behavior: "smooth",
    block: "center",
    inline: "nearest",
  });
}

// ── Event listeners ───────────────────────────────────────────────────────────

els.startDemoBtn.addEventListener("click", () => {
  if (state.listening) {
    stopListening();
  } else {
    startListening();
  }
});
els.restartBtn?.addEventListener("click", () => {
  startExercise({ withDemo: false });
});
els.startBtn.addEventListener("click", () => {
  const trainingActive = isTrainingActive();
  if (trainingActive) {
    stopExercise();
  } else {
    startExercise({ withDemo: false });
  }
});
els.clearBtn?.addEventListener("click", () => {
  resetPerformance();
  draw();
});
els.openTimeReportBtn.addEventListener("click", openTimeReport);
els.closeTimeReportBtn.addEventListener("click", closeTimeReport);
els.timeReportBackdrop.addEventListener("click", closeTimeReport);
document.addEventListener(
  "pointerdown",
  (event) => {
    if (els.timeReportPanel.hidden) return;
    if (els.timeReportPanel.contains(event.target)) return;
    if (els.openTimeReportBtn.contains(event.target)) return;
    closeTimeReport();
  },
  true,
);

els.sectionInput.addEventListener("change", () => {
  persistUiSettings();
  onSectionChange();
});
els.exerciseInput.addEventListener("change", () => {
  persistUiSettings();
  syncMeterButtons();
  onExerciseChange();
});

els.importMidiBtn.addEventListener("click", () => els.importMidiInput.click());
els.importMidiInput.addEventListener("change", () => {
  const file = els.importMidiInput.files[0];
  if (file) onUserMidiImport(file);
});
els.clearImportMidiBtn.addEventListener("click", clearImportedMidiFile);
els.toastCloseBtn.addEventListener("click", hideTrainingToast);
els.closeTakeSummaryBtn.addEventListener("click", closeTakeSummary);
els.repeatTakeBtn.addEventListener("click", repeatExercise);
els.nextExerciseBtn.addEventListener("click", goToNextExercise);
els.inlineRepeatTakeBtn.addEventListener("click", repeatExercise);
els.inlineNextExerciseBtn.addEventListener("click", goToNextExercise);
els.openStudyPickerBtn.addEventListener("click", openStudyPicker);
els.cancelStudyPickerBtn.addEventListener("click", cancelStudyPicker);
els.confirmStudyPickerBtn.addEventListener("click", closeStudyPicker);
els.studyPickerModal.addEventListener("click", (event) => {
  if (event.target === els.studyPickerModal) cancelStudyPicker();
});
els.studyMeterButtons.forEach((button) => {
  button.addEventListener("click", async () => {
    if (button.disabled) return;
    state.exerciseMeter = button.dataset.studyMeter;
    syncMeterButtons();
    await onExerciseChange();
  });
});
els.studyLengthButtons.forEach((button) => {
  button.addEventListener("click", async () => {
    if (button.disabled) return;
    state.exerciseLength = Number(button.dataset.studyLength);
    syncLengthButtons();
    await onExerciseChange();
  });
});

els.toleranceInput.addEventListener("input", () => {
  syncToleranceDisplay();
  persistUiSettings();
});
els.bpmInput.addEventListener("change", () => {
  persistUiSettings();
  draw();
});
els.bpmInput.addEventListener("input", () => {
  els.bpmValue.textContent = `${els.bpmInput.value} BPM`;
  syncBpmPresets();
  metronome.setBpm(currentBpm());
  persistUiSettings();
  draw();
});
els.bpmPresets.forEach((button) => {
  button.addEventListener("click", () => {
    els.bpmInput.value = button.dataset.bpm;
    syncBpmPresets();
    metronome.setBpm(currentBpm());
    persistUiSettings();
    draw();
  });
});

els.loopEnabledInput.addEventListener("change", () => {
  handleLoopControlsChange();
  if (els.loopEnabledInput.checked) {
    showTrainingToast(t("toast.loopHint"), { count: null, timeout: 4000 });
  }
});
els.loopStartInput.addEventListener("input", handleLoopControlsChange);
els.loopEndInput.addEventListener("input", handleLoopControlsChange);

els.sourceTabs.forEach((button) => {
  button.addEventListener("click", () =>
    selectInputSource(button.dataset.source),
  );
});
els.closeInputSettingsBtn.addEventListener("click", closeInputSettings);
els.inputSettingsModal.addEventListener("click", (event) => {
  if (event.target === els.inputSettingsModal) closeInputSettings();
});
els.closeTempoSettingsBtn.addEventListener("click", closeTempoSettings);
els.tempoSettingsModal.addEventListener("click", (event) => {
  if (event.target === els.tempoSettingsModal) closeTempoSettings();
});
els.openAppSettingsBtn.addEventListener("click", openAppSettings);
els.closeAppSettingsBtn.addEventListener("click", closeAppSettings);
els.appSettingsModal.addEventListener("click", (event) => {
  if (event.target === els.appSettingsModal) closeAppSettings();
});
els.resetStatsBtn.addEventListener("click", resetSavedStats);
window.addEventListener(
  "keydown",
  (event) => {
    if (event.key === "Escape" && !els.inputSettingsModal.hidden) {
      closeInputSettings();
      return;
    }

    if (event.key === "Escape" && !els.tempoSettingsModal.hidden) {
      closeTempoSettings();
      return;
    }

    if (event.key === "Escape" && !els.appSettingsModal.hidden) {
      closeAppSettings();
      return;
    }

    if (event.key === "Escape" && !els.studyPickerModal.hidden) {
      cancelStudyPicker();
      return;
    }

    if (event.key === "Escape" && !els.takeSummaryModal.hidden) {
      closeTakeSummary();
      return;
    }

    if (event.key === "Escape" && !els.timeReportPanel.hidden) {
      closeTimeReport();
      return;
    }

    if (shouldHandleTransportShortcut(event)) {
      const key = event.key.toLowerCase();

      if (key === "r" && isTrainingActive()) {
        event.preventDefault();
        event.stopPropagation();
        if (!event.repeat) startExercise({ withDemo: false });
        return;
      }

      if (key === "p" && !state.listening) {
        event.preventDefault();
        event.stopPropagation();
        if (event.repeat) return;
        if (isTrainingActive()) {
          stopExercise();
        } else {
          startExercise({ withDemo: false });
        }
        return;
      }

      if (event.key === "Escape") {
        if (state.listening) {
          event.preventDefault();
          event.stopPropagation();
          stopListening();
          return;
        }

        if (isTrainingActive()) {
          event.preventDefault();
          event.stopPropagation();
          stopExercise();
          return;
        }
      }
    }

    if (event.code === "Space" && shouldHandleSpaceHit(event)) {
      event.preventDefault();
      event.stopPropagation();
      if (event.repeat) return;
      pulseClickButton();
      recordClickHit(event);
    }
  },
  true,
);

function shouldHandleTransportShortcut(event) {
  if (event.metaKey || event.ctrlKey || event.altKey) return false;
  if (
    !els.inputSettingsModal.hidden ||
    !els.tempoSettingsModal.hidden ||
    !els.appSettingsModal.hidden ||
    !els.studyPickerModal.hidden ||
    !els.takeSummaryModal.hidden
  )
    return false;
  const tag = event.target?.tagName;
  return (
    !event.target?.isContentEditable &&
    !["INPUT", "SELECT", "TEXTAREA"].includes(tag)
  );
}

function shouldHandleSpaceHit(event) {
  if (!isDesktopPointer()) return false;
  if (currentInputSource() !== "click") return false;
  if (els.clickHitBtn.hidden) return false;
  if (
    !els.inputSettingsModal.hidden ||
    !els.tempoSettingsModal.hidden ||
    !els.appSettingsModal.hidden ||
    !els.studyPickerModal.hidden ||
    !els.takeSummaryModal.hidden
  )
    return false;
  const tag = event.target?.tagName;
  return (
    !event.target?.isContentEditable &&
    !["INPUT", "SELECT", "TEXTAREA"].includes(tag)
  );
}

let clickHitPointerHandledAt = 0;
els.clickHitBtn.addEventListener("pointerdown", (event) => {
  if (event.button && event.button !== 0) return;
  clickHitPointerHandledAt = performance.now();
  setClickButtonPressed(true);
  if (event.isTrusted) els.clickHitBtn.setPointerCapture?.(event.pointerId);
  recordClickHit(event, { defer: true });
});
els.clickHitBtn.addEventListener("pointerup", () =>
  setClickButtonPressed(false),
);
els.clickHitBtn.addEventListener("pointercancel", () =>
  setClickButtonPressed(false),
);
els.clickHitBtn.addEventListener("lostpointercapture", () =>
  setClickButtonPressed(false),
);
els.clickHitBtn.addEventListener("click", (event) => {
  if (performance.now() - clickHitPointerHandledAt < 300) {
    event.preventDefault();
    return;
  }
  pulseClickButton();
  recordClickHit(event);
});

els.midiLatencyInput.addEventListener("input", () => {
  els.midiLatencyValue.textContent = `${els.midiLatencyInput.value} ms`;
  persistUiSettings();
});

els.midiBtn.addEventListener("click", () => {
  selectInputSource("midi");
  if (midiInput.access) {
    midiInput.stop();
    saveSettings({ midiActive: false });
    renderMidiToggle();
    return;
  }

  metronome.ready();
  if (audioInput.stream) {
    audioInput.stop();
    saveSettings({ audioActive: false });
    renderAudioToggle();
  }
  midiInput
    .init()
    .then((active) => {
      saveSettings({ midiActive: Boolean(active) });
      renderMidiToggle();
    })
    .catch(() => {
      setPill(els.midiStatus, "warn", t("status.permissionDenied"));
      renderMidiToggle();
    });
});
els.midiRefreshBtn.addEventListener("click", () => {
  selectInputSource("midi");
  metronome.ready();
  if (audioInput.stream) {
    audioInput.stop();
    saveSettings({ audioActive: false });
    renderAudioToggle();
  }
  if (midiInput.access) {
    midiInput.refreshDevices();
    renderMidiToggle();
  } else {
    midiInput
      .init()
      .then((active) => {
        saveSettings({ midiActive: Boolean(active) });
        renderMidiToggle();
      })
      .catch(() => {
        setPill(els.midiStatus, "warn", t("status.permissionDenied"));
        renderMidiToggle();
      });
  }
});
els.midiDeviceSelect.addEventListener("change", () => {
  const selectedOption = els.midiDeviceSelect.selectedOptions[0];
  const inputName = selectedOption?.textContent || "";
  midiInput.setInputDevice(els.midiDeviceSelect.value, inputName);
  saveSettings({
    midiInputId: els.midiDeviceSelect.value,
    midiInputName: inputName,
  });
});
els.learnBtn.addEventListener("click", () => {
  if (midiInput.learning) {
    midiInput.stopLearn();
    els.learnBtn.textContent = t("input.midiLearn");
  } else {
    midiInput.startLearn();
    els.learnBtn.textContent = t("input.waitingNote");
  }
});

els.audioBtn.addEventListener("click", () => {
  selectInputSource("audio");
  if (audioInput.stream) {
    audioInput.stop();
    saveSettings({ audioActive: false });
    renderAudioToggle();
  } else {
    audioInput
      .start(els.audioDeviceSelect.value)
      .then(() => {
        saveSettings({ audioActive: true });
        renderAudioToggle();
      })
      .catch(() => {
        setPill(els.audioStatus, "warn", t("status.permissionDenied"));
        renderAudioToggle();
      });
  }
});
els.audioDeviceSelect.addEventListener("change", () => {
  saveSettings({ audioDeviceId: els.audioDeviceSelect.value });
  if (audioInput.stream) audioInput.start(els.audioDeviceSelect.value);
});

[
  els.demoInstrumentSelect,
  els.demoVolumeInput,
  els.clickVolumeInput,
  els.clickSoundSelect,
  els.keepMetronomeInput,
  els.listenMetronomeInput,
  els.midiFeedbackInput,
  els.audioSensitivity,
].forEach((control) => {
  control.addEventListener("input", persistUiSettings);
  control.addEventListener("change", persistUiSettings);
});

els.audioSensitivity.addEventListener("input", syncAudioGainDisplay);

window.addEventListener("resize", draw);

// ── Settings persistence ──────────────────────────────────────────────────────

function syncBpmPresets() {
  els.bpmValue.textContent = `${els.bpmInput.value} BPM`;
  if (els.railBpmDisplay) els.railBpmDisplay.textContent = els.bpmInput.value;
  els.bpmPresets.forEach((button) => {
    button.classList.toggle(
      "active",
      button.dataset.bpm === els.bpmInput.value,
    );
  });
}

function syncToleranceDisplay() {
  els.toleranceValue.textContent = `${els.toleranceInput.value} ms`;
  if (els.railTolDisplay)
    els.railTolDisplay.textContent = els.toleranceInput.value;
}

function applyPersistedSettings() {
  if (persistedSettings.bpm) {
    els.bpmInput.value = persistedSettings.bpm;
    syncBpmPresets();
  }
  if (persistedSettings.tolerance) {
    els.toleranceInput.value = persistedSettings.tolerance;
  }
  if (persistedSettings.demoInstrument)
    els.demoInstrumentSelect.value = persistedSettings.demoInstrument;
  if (persistedSettings.demoVolume)
    els.demoVolumeInput.value = persistedSettings.demoVolume;
  if (persistedSettings.clickVolume)
    els.clickVolumeInput.value = persistedSettings.clickVolume;
  if (persistedSettings.clickSound)
    els.clickSoundSelect.value = persistedSettings.clickSound;
  if (typeof persistedSettings.keepMetronome === "boolean")
    els.keepMetronomeInput.checked = persistedSettings.keepMetronome;
  if (typeof persistedSettings.listenMetronome === "boolean")
    els.listenMetronomeInput.checked = persistedSettings.listenMetronome;
  if (typeof persistedSettings.midiFeedback === "boolean")
    els.midiFeedbackInput.checked = persistedSettings.midiFeedback;
  if (typeof persistedSettings.loopEnabled === "boolean")
    els.loopEnabledInput.checked = persistedSettings.loopEnabled;
  if (persistedSettings.loopStart)
    els.loopStartInput.value = persistedSettings.loopStart;
  if (persistedSettings.loopEnd)
    els.loopEndInput.value = persistedSettings.loopEnd;
  if (persistedSettings.audioSensitivity)
    els.audioSensitivity.value = persistedSettings.audioSensitivity;
  syncAudioGainDisplay();
  syncToleranceDisplay();
  if (persistedSettings.midiLatency) {
    els.midiLatencyInput.value = persistedSettings.midiLatency;
    els.midiLatencyValue.textContent = `${persistedSettings.midiLatency} ms`;
  }
  if (persistedSettings.midiInputId || persistedSettings.midiInputName) {
    midiInput.setPreferredInput({
      id: persistedSettings.midiInputId,
      name: persistedSettings.midiInputName,
    });
  }
  if (persistedSettings.learnedTrigger) {
    midiInput.setLearnedTrigger(persistedSettings.learnedTrigger);
    els.learnedNote.textContent = t("input.trigger", {
      label: persistedSettings.learnedTriggerLabel || t("input.triggerSaved"),
    });
  }
}

function persistUiSettings() {
  saveSettings({
    bpm: els.bpmInput.value,
    sectionId: els.sectionInput.value,
    exerciseId: els.exerciseInput.value,
    exerciseMeter: state.exerciseMeter,
    exerciseLength: state.exerciseLength,
    tolerance: els.toleranceInput.value,
    demoInstrument: els.demoInstrumentSelect.value,
    demoVolume: els.demoVolumeInput.value,
    clickVolume: els.clickVolumeInput.value,
    clickSound: els.clickSoundSelect.value,
    keepMetronome: els.keepMetronomeInput.checked,
    listenMetronome: els.listenMetronomeInput.checked,
    midiFeedback: els.midiFeedbackInput.checked,
    inputSource: currentInputSource(),
    loopEnabled: els.loopEnabledInput.checked,
    loopStart: els.loopStartInput.value,
    loopEnd: els.loopEndInput.value,
    audioSensitivity: els.audioSensitivity.value,
    midiLatency: els.midiLatencyInput.value,
    audioDeviceId: els.audioDeviceSelect.value,
    midiInputId: els.midiDeviceSelect.value,
    midiInputName: els.midiDeviceSelect.selectedOptions[0]?.textContent || "",
  });
}

// ── Bootstrap ─────────────────────────────────────────────────────────────────

setupLanguageSelect(els.languageSelect);
translateStaticDom();
syncClickInputCopy();
applyPersistedSettings();
syncBpmPresets();
renderMidiToggle();
renderAudioToggle();
syncInputSourceUi();
updateTransportButtons();
els.midiLastMessage.textContent = t("input.lastMessage", {
  message: t("input.noMessage"),
});
els.profileStatus.textContent = `${t("status.localProfile")} ${t("status.activeSuffix")}`;
state.progress = loadProgress(state.profile.id);
renderProgressSummary(summarizeProgress(state.progress));

// Auto-reconnect MIDI if it was active in the last session
if (persistedSettings.midiActive && currentInputSource() === "midi") {
  midiInput
    .init()
    .then((active) => {
      if (!active) saveSettings({ midiActive: false });
      renderMidiToggle();
    })
    .catch(() => renderMidiToggle());
}

// List audio devices, then restore the saved device ID (which gets lost during
// listDevices because renderAudioDevices repopulates the <select>), and
// auto-start if audio was active.
audioInput.listDevices().then(() => {
  if (persistedSettings.audioDeviceId) {
    els.audioDeviceSelect.value = persistedSettings.audioDeviceId;
  }
  if (persistedSettings.audioActive && currentInputSource() === "audio") {
    audioInput
      .start(els.audioDeviceSelect.value)
      .then(renderAudioToggle)
      .catch(() => renderAudioToggle());
  }
});

// Load the exercise library (async – will draw once ready)
initExerciseLibrary();

const desktopPointerQuery = window.matchMedia(
  "(hover: hover) and (pointer: fine)",
);
if (desktopPointerQuery.addEventListener) {
  desktopPointerQuery.addEventListener("change", syncClickInputCopy);
} else {
  desktopPointerQuery.addListener(syncClickInputCopy);
}
