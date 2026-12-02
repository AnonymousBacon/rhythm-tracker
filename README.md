# Rhythm Tracker

The stimulus and data-collection page for the Human Vision project _Eye Movements and Rhythm Reproduction_.
Participants read a short rhythm on a single-line staff and tap it on the Space bar with a metronome.
The page records every tap and scores it against the notes. It does no eye tracking.

**For the eye-tracking sessions, use `experiment-builder/`, not the page.** There, Experiment Builder runs each trial, so taps, audio and gaze share the EyeLink clock. See `experiment-builder/BUILD.md`. The page is for trying phrases and tapping without the tracker.

## Files

| Path                      | What it is                                                                          |
| ------------------------- | ----------------------------------------------------------------------------------- |
| `experiment-builder/`     | The task for Experiment Builder: custom class, stimulus files, EDF scoring, build steps |
| `rhythm-trainer.html`     | The browser version: phrases, drawing, metronome, scoring, saving, export           |
| `grepped/`                | Functions copied from `reference/` and used by the page. Each file says where it came from |
| `archive/`                | The page as it was before it was stripped down on 2026-12-01                        |
| `reference/glisso/`       | Code downloaded from glisso.net (minified) that was studied while designing this    |
| `reference/rhythm-coach/` | Code downloaded from rhythm-coach.pages.dev that was studied while designing this   |
| `.claude/launch.json`     | Lets Claude Code start a local server to preview the page                           |

## Running it

Serve the folder and open the page. Opening the file directly does not work, because the page imports `grepped/` as a module. Always use the same address, because saved data belongs to it:

```bash
cd "/Users/baron/Documents/Projects/rhythm tracker" && python3 -m http.server 8765
```

Then open <http://localhost:8765/rhythm-trainer.html>.

## Running a session

1. Enter the participant ID. Tempo (80 BPM), bars (4) and phrase count (24) are fixed by the study design; change `BPM`, `BARS` or `N_PHRASES` at the top of the script if the design changes.
2. **Practice trial** runs a phrase from outside the main set. **Start session** runs the full set in a random order for this participant.
3. Keys: **Space** shows the phrase and starts it, then is used for every tap. **R** retries the phrase (once). **Esc** stops the trial or ends the session.
4. After each session, download the CSVs.

## Where the data goes

Each attempt is saved in the browser's `localStorage` (key `rhythm-task-records`) as soon as it ends.
That storage belongs to one browser profile and one address, and is lost if site data is cleared,
so download the CSVs after every session.

| File         | One row per  | Contents                                                                                                                                                                                      |
| ------------ | ------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `trials.csv` | attempt      | status, on / early / late / missed / extra, played %, offset mean / SD / mean absolute, all settings, epoch timestamps, screen geometry                                                       |
| `notes.csv`  | note or rest | type, bar, beat, verdict, expected_ms, window_start_ms, window_end_ms, tap_ms, offset_ms, zone_start_ms, zone_end_ms, the same times as epoch ms, x_px, y_px, aoi_left_px, aoi_right_px |
| `taps.csv`   | Space press  | t_ms, epoch_ms, role, matched symbol, and that symbol's expected_ms, window_start_ms, window_end_ms, offset_ms                                                                                |

Every row starts with `participant, session_id, is_practice, trial_number, phrase_id, attempt` so the files join.
All times keep 0.1 ms. `_ms` columns are relative to beat 1 of bar 1. `_epoch_ms` columns are Unix ms, for lining up with other recordings.

- **Hit window** (`window_start_ms` to `window_end_ms`): expected time ± the on-time window. A tap inside it is "on".
- **Zone** (`zone_start_ms` to `zone_end_ms`): from halfway through the previous symbol to halfway through this one. A tap in the zone belongs to this note; outside the window it is "early" or "late".

## Layout

Four bars fill one line, sized to the window.
