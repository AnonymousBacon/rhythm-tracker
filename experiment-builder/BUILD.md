# Building the rhythm task in Experiment Builder

Experiment Builder (EB) runs every trial. EB shows the phrase, plays the clicks, records each Space
press and writes all of them into the EyeLink data file (EDF) on the tracker's clock.
`rhythm_task.py` runs inside EB as a custom class: it picks each participant's trial order and
writes each trial's variables and its 16 beat interest areas into the EDF.
`score_edf.py` scores the EDF afterwards.

Lab setup: EB 2.4 or newer on the Windows Display PC, with an ASIO sound card.

## 1. Make the stimulus files (once, on any computer)

```
python3 rhythm_task.py stimuli
```

This writes 55 files to `stimuli/`:
- `phrase001.png` to `phrase024.png`, plus `phrase101.png` and `phrase102.png` for practice, all at 1920×1080
- one `.ias` file per phrase
- `clicks.wav`
- `tapalong.png`
- `phrases.csv`

The phrases come from fixed seeds, so every run writes identical files. If the lab monitor isn't
1920×1080, change `SCREEN_W` and `SCREEN_H` in `rhythm_task.py` to its resolution and run the command again.

## 2. Project settings

- **Display resolution:** 1920×1080, the same as `SCREEN_W` × `SCREEN_H`.
- **Audio driver:** ASIO (Preferences → Experiment → Audio).
- **Library Manager:**
  - Images: import every `phrase*.png` and `tapalong.png`.
  - Sounds: import `clicks.wav`.
  - Custom Class: add `rhythm_task.py`.
- **Custom class instance:** create one instance of class `RhythmTask` and name it **RHYTHM**.

## 3. Structure

```
Experiment
├─ EL_CAMERA_SETUP                       calibration
├─ EXECUTE  RHYTHM.setup(participant = the session name)
├─ TAPALONG block   data source: 1 row
│   └─ TRIAL  (EXECUTE RHYTHM.prepare_tapalong → trial core)
├─ PRACTICE block   data source: 2 rows, column number = 1, 2
│   └─ TRIAL  (EXECUTE RHYTHM.prepare_practice(number) → trial core)
└─ MAIN block       data source: 24 rows, column trial_number = 1 … 24
    └─ TRIAL  (EXECUTE RHYTHM.prepare_trial(trial_number) → trial core)
                     recalibrate (EL_CAMERA_SETUP) after trial_number 12
```

The data source holds only trial numbers. `setup()` builds this participant's order from the
session name, so the same participant ID always gives the same order. Each `prepare_…` node
must be the **first node** in its TRIAL sequence. That way its messages land inside the trial in the EDF.

## 4. Trial core (the same in all three blocks)

| # | Node | Settings |
|---|---|---|
| 1 | DRIFT_CORRECT | (default) |
| 2 | RECORDING sequence starts | Record = on |
| 3 | DISPLAY_SCREEN | full-screen image, Source File Name = `@RHYTHM.image_file@`, Message = `PHRASE_ON` |
| 4 | KEYBOARD trigger `READY` | key = space, Message = `READY` (participant starts when ready) |
| 5 | PLAY_SOUND | file = `clicks.wav`, Message = `AUDIO_ONSET`, placed directly after the trigger |
| 6 | NULL_ACTION `LOOP` | (no settings) |
| 7 | KEYBOARD trigger `TAP` | key = space, Message = `TAP`, connects back to `LOOP` |
| 8 | TIMER trigger `END` | from `LOOP`, Duration = `15500 - (@LOOP.time@ - @PLAY_SOUND.time@)` |

Both `TAP` and `END` leave `LOOP`. Each Space press writes `TAP` and returns to `LOOP`, so EB keeps
recording until `END` fires. The duration formula keeps the end at 15.5 s after the audio starts.
A plain 15500 would restart from the latest tap.

**After recording:**
- **Main block:** show a screen that says "Space = next". When `@RHYTHM.attempt@` = 1, add "R = repeat".
  - Space: the next trial.
  - R: EB's Recycle Data Line action, which runs the same row again. `prepare_trial()` then
    counts attempt 2 and writes it into the EDF.
- **Practice block:** practice trials may repeat freely.

## 5. First lab test (about 15 minutes, before any participant)

1. **The class loads.** Run the project with a test session name, for example `T01`. If EB reports a
   Python error in `rhythm_task.py`, send it to me. The file is written for both Python 2.7 and
   Python 3, but it hasn't run inside EB yet.
2. **The image changes.** Each trial should show a different phrase. If every trial shows the same
   phrase, EB isn't reading `@RHYTHM.image_file@`.
3. **The messages reach the EDF.** Open the EDF in Data Viewer.
   - Each trial should have the variables `participant`, `block`, `trial_number`, `phrase_id`,
     `level` and `attempt`.
   - Each trial should have 16 interest areas named `beat01` to `beat16`.
   - If they're missing, `RHYTHM.messages_sent` was False. That means pylink isn't reachable from
     the custom class. Tell me, and I'll switch to EB's SEND_EL_MESSAGE nodes.
4. **Each trial ends 15.5 s after AUDIO_ONSET.** Check this in Data Viewer's message list, on a
   trial where you tapped a lot.
5. **Audio delay.** Measure the delay from `AUDIO_ONSET` to sound at the headphones once. One way:
   a microphone at the headphones, recorded by the tracker's analog input or a second recorder,
   with a flash on screen. Pass the delay to `score_edf.py` as `--audio-latency-ms`. The
   tap-along correction already removes the keyboard delay and each person's habit of tapping early.

## 6. Scoring

Convert each EDF with `edf2asc` (from the EyeLink Developers Kit), then run:

```
python3 score_edf.py results data/*.asc --audio-latency-ms 0
```

This writes three files to `results/`:

| File | One row per | Contents |
|---|---|---|
| `trials.csv` | trial | `mean_error_ms`, `log_mean_error`, `hit_rate`, tap counts, exclusion flags |
| `notes.csv` | note | expected and tapped times, as ms from the downbeat and as EDF time, plus the note's beat cell |
| `taps.csv` | Space press | its EDF time |

Fixations come from the same EDF (Data Viewer's fixation report), on the same clock.
