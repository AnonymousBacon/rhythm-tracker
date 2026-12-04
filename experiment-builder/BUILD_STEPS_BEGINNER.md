# Building the Rhythm Tracker version in Experiment Builder (beginner steps)

This follows `experiment-builder/BUILD.md` in the rhythm-tracker repo, written out click by click,
starting from what you've already built (PRACTICE and BLOCK, each with
DRIFT_CHECK → RECORDING → FEEDBACK → KEYBOARD).

**(check)** = I'm not sure of the exact name in your version of Experiment Builder. Look nearby
or send a screenshot.

---

## What's different from before

| Before (my asset pack) | Now (rhythm-tracker) |
|---|---|
| Images from `rhythm_eb_assets.zip` | Images from the repo: `experiment-builder/stimuli/` |
| Data source lists the rhythms | Data source lists only trial numbers. The **RHYTHM** custom class picks each participant's order. |
| `metronome_80bpm.wav` | `clicks.wav` |
| Messages STIM_ONSET / SYNCTIME / KEY_DOWN / KEY_UP | **PHRASE_ON / READY / AUDIO_ONSET / TAP** |
| Rhythm appears, clicks start 0.5 s later | Rhythm appears, **participant presses space when ready**, clicks start |
| Key press and release | Key press only (TAP) |
| 3 blocks with breaks | 1 MAIN block of 24, recalibration after trial 12 |
| One interest area per note | One interest area per **beat** (16), written by RHYTHM automatically |

**Throw away `rhythm_eb_assets.zip`. Use only the repo's files from now on.**

---

## PART 0: Files

From the repo's `experiment-builder/` folder:

| File | What it is |
|---|---|
| `rhythm_task.py` | The custom class. Use the copy from `main` (it includes the `order_ok()` fix and the no-parameter methods below). |
| `stimuli/phrase001.png` to `phrase024.png` | 24 main rhythms |
| `stimuli/phrase101.png`, `phrase102.png` | 2 practice rhythms |
| `stimuli/clicks.wav` | 4 count-in + 16 clicks, first click at 0 ms |
| `score_edf.py` | Scoring afterwards (not used inside Experiment Builder) |

### Getting the files onto the lab PC

The lab Windows PC is reached through knuth. Download the repo (GitHub → **Code → Download ZIP**, unzip it to the Desktop), then:

On the Mac (**keep the `:` at the end**; without it scp only makes a local copy):
```bash
scp -r ~/Desktop/rhythm-tracker-main YOUR_HMC_USERNAME@cs.hmc.edu:
```

```bash
ssh YOUR_HMC_USERNAME@cs.hmc.edu
```

On knuth:
```bash
scp -r rhythm-tracker-main LAB_USER@LAB_PC_IP:"C:/Users/LAB_USER/Desktop"
```

Type `exit` to leave knuth. To update only `rhythm_task.py` later, send just that file the same two hops (`.../experiment-builder/rhythm_task.py` instead of the folder, no `-r`), then re-add it in the Library Manager.

---

## PART 1: Settings and library

1. **Edit → Preferences**
   - Display: `1920 × 1080`
   - Audio: driver **ASIO** (Preferences → Experiment → Audio)
   - **Experiment** (top item on the left) → tick **Enable Custom Class**. Without this the Custom Class tab is greyed out.
2. **Edit → Library Manager**
   - Delete the old E01–H08, P1–P3 images and `metronome_80bpm.wav`
   - **Image** tab → Add → every `phrase*.png` (26 files, from `stimuli/`)
   - **Audio** tab → Add → `clicks.wav`
   - **Custom Class** tab → Add → `rhythm_task.py`
3. Make the **RHYTHM** object:
   - On the **main canvas**, drag **Other → Custom Class Instance** onto the canvas. No arrows needed.
   - Properties: **Custom Class** = `RhythmTask`, **Label** = **`RHYTHM`** (exactly that; everything else refers to it by that name).

---

## PART 2: The finished structure (pictures)

Red dashed boxes are the ones you still need to add. Colors show which tab of the node palette the box comes from.

**Picture 1: main canvas**

![Main canvas](diagrams/1_main_canvas.png)

**Picture 2: inside PRACTICE and MAIN.** Each holds one TRIAL sequence.

![Inside each block](diagrams/2_inside_blocks.png)

**Picture 3: inside each TRIAL**

![Inside each trial](diagrams/3_inside_trials.png)

**Picture 4: inside RECORDING.** It's the same in both TRIALs.

![Inside recording](diagrams/4_recording.png)

The **PREPARE** box must be the **first box after START** in each TRIAL.

There's no tap-along block. Without it, `score_edf.py` scores timing without a per-person offset correction (the offset is 0).

---

## PART 3: Main canvas

Add two boxes between CAMERA_SETUP and the first block.

**SET_ID** gives RHYTHM the session name (the participant ID you type when the run starts):
1. Drag in **Action → Update Attribute** and label it `SET_ID`.
2. In its Properties, open the attribute list (**…**) **(check)** and add one row:
   - **Attribute:** reference picker → **RHYTHM → participant**
   - **Value:** reference picker → the top experiment item → **Session Name** **(check)**

**SETUP** builds this participant's trial order:
1. Drag in **Action → Execute** and label it `SETUP`.
2. **Execute Method:** pick **RHYTHM → setup** from the dropdown / **…** picker. No parameter needed.
   (If a `participant` parameter does show up, you can reference Session Name there instead and skip SET_ID.)

Connect: `CAMERA_SETUP → SET_ID → SETUP → PRACTICE`.

Rename your existing **BLOCK** to **MAIN** (Label).

Final order on the main canvas:
`START → instructions → CAMERA_SETUP → SET_ID → SETUP → PRACTICE → MAIN → THANK_YOU → SPACE`

**Instruction text:** update the trial instructions: *"When the rhythm appears, read it, then press SPACE to start the clicks. After 4 count-in clicks, tap the rhythm."*

---

## PART 4: The three blocks

Each block (PRACTICE, MAIN) holds **one TRIAL sequence**. Your PRACTICE and BLOCK currently have the trial boxes directly inside them, so move them into a TRIAL layer:

1. Open the block. Ctrl+click DRIFT_CHECK, RECORDING, FEEDBACK and KEYBOARD, then press **Ctrl+X**.
2. Drag in **Other → Sequence**, label it `TRIAL`, and connect **START → TRIAL**. Record ✗.
3. Open TRIAL, press **Ctrl+V**, and reconnect.

### Data sources (on the TRIAL sequence of each block; no randomization anywhere)

The RHYTHM class picks the order, so leave Experiment Builder's randomization **off**.

The data source only sets how many times the trial runs. RHYTHM counts the trials itself.

| Block | Data source (type it in the editor, or import a 1-column file) | Iteration Count |
|---|---|---|
| PRACTICE | column `number`, rows `1`, `2` | 2 |
| MAIN | column `trial_number`, rows `1` … `24` | 24 |

How to fill it in:
1. Click the **TRIAL** box, then in Properties click **Data Source → …** to open the table.
2. Delete every old column (from practice.txt / trials.txt): click the column header → **Delete Column** **(check)**.
3. **Add Column**: the name from the table above, Type **Number**.
4. **Add Row**: 2 rows (PRACTICE) or 24 rows (MAIN), and type 1, 2, 3 … down the column.

**Iteration Count is greyed out** on TRIAL once there's a data source. That's normal: Experiment Builder runs TRIAL once per row, so the number of rows *is* the iteration count. A retry (RECYCLE) adds its extra run by itself.

![Data source tables](diagrams/data_sources.png)

### PREPARE box (first box in each TRIAL)

1. Drag in **Action → Execute** and label it `PREPARE`. Connect **START → PREPARE → DRIFT_CHECK**.
2. Set **Execute Method** (pick it from the dropdown / **…** picker; no parameters needed):
   - PRACTICE: `RHYTHM.prepare_practice` (counts 1, 2 by itself)
   - MAIN: `RHYTHM.prepare_trial` (counts 1–24 by itself)

### DRIFT_CHECK

Leave it at the default (screen center).

### After RECORDING

- **PRACTICE:** keep FEEDBACK + SPACE. Text: *"Press SPACE for the next practice rhythm."*
- **MAIN:** see Part 6.

---

## PART 5: RECORDING (the same in both blocks)

Build it once, then copy and paste it into the other TRIAL. Delete the old contents first (keep START). **Record ✓.**

| # | Box (tab) | Label | Settings |
|---|---|---|---|
| 1 | Display Screen (Action) | `SHOW_PHRASE` | Image `@RHYTHM.image_file@`, Message `PHRASE_ON` (steps below) |
| 2 | Keyboard (Trigger) | `READY` | Keys: space. Message `READY` |
| 3 | Play Sound (Action) | `PLAY_CLICKS` | File `clicks.wav`. Message **`AUDIO_ONSET`** |
| 4 | Null Action (Action) | `LOOP` | nothing |
| 5 | Keyboard (Trigger) | `TAP` | Keys: space. Message `TAP` |
| 6 | Timer (Trigger) | `END` | Duration: `=15500 - (@LOOP.time@ - @PLAY_CLICKS.time@)` |

**SHOW_PHRASE, step by step**
1. Double-click SHOW_PHRASE to open the Screen Builder.
2. Toolbar → **Insert Image Resource** **(check)** → click the blank screen → pick any `phrase….png`.
3. Click the image. **Location** `960, 540` with Location Type **Center** (or `0, 0` if it's Top-left). The images are exactly 1920 × 1080, so it should cover the whole screen.
4. Still on the image: **Source File Name → … → Reference** → **RHYTHM → image_file**. It should read `@RHYTHM.image_file@`. Without this, every trial shows the same picture.
5. Close the Screen Builder, click the **SHOW_PHRASE box itself** (not the image), and set **Message** = `PHRASE_ON`.

No interest areas needed on this screen: RHYTHM writes them.

**Arrows:**
```
START → SHOW_PHRASE → READY → PLAY_CLICKS → LOOP
LOOP → TAP → LOOP          (the loop: catches every tap)
LOOP → END                 (END is the last box)
```

**The END timer formula** keeps the trial ending exactly 15.5 s after the clicks start, even though every tap restarts LOOP. A plain `15500` would restart after each tap.
- Type it starting with `=` so Experiment Builder treats it as a calculation **(check)**.
- Insert `@LOOP.time@` and `@PLAY_CLICKS.time@` with the reference picker. If your Play Sound box has a different label, use that name.

**Audio syncing** comes from three things together:
1. The **ASIO** driver.
2. `clicks.wav` starts with a click at 0 ms.
3. The `AUDIO_ONSET` message.

Beat 1 of bar 1 is AUDIO_ONSET + 3000 ms, and every beat is 750 ms later. `score_edf.py` does this math.

---

## PART 6: MAIN only: next / repeat / recalibrate

After RECORDING inside MAIN's TRIAL:

| Box | Label | Settings |
|---|---|---|
| Display Screen | `NEXT` | Text: *"SPACE = next rhythm,   R = repeat this one"* |
| Keyboard | `SPACE` | Keys: space |
| Keyboard | `R` | Keys: r |
| Execute (Action) | `RETRY` | Execute Method: `RHYTHM.retry` (tells RHYTHM the next trial repeats this rhythm) |
| Recycle Data Line (Action) **(check)** | `RECYCLE` | Mode: immediately / next **(check)** |
| Conditional (Trigger) | `IS_TRIAL_12` | Attribute `@RHYTHM.trial_number@` (… → RHYTHM → trial_number), Comparator `==`, Value `12`. Draw IS_TRIAL_12 → RECALIBRATE as the **True** branch **(check)**; no False arrow. |
| EyeLink Camera Setup | `RECALIBRATE` | default |

**Arrows:**
```
RECORDING → NEXT
NEXT → SPACE → IS_TRIAL_12 → (true)  → RECALIBRATE
                            (false) → (end of trial)
NEXT → R → RETRY → RECYCLE
```

RECYCLE adds one extra run of the trial; RETRY makes that extra run show the same rhythm again (as attempt 2).

**Repeat only once:** `@RHYTHM.attempt@` is 1 on the first try and 2 on the repeat. To allow only one repeat, either:
- tell participants "R only once", or
- put a Conditional `@RHYTHM.attempt@ equals 1` between R and RETRY **(check)**.

If the conditional or recycle part is confusing, skip it for now: SPACE → end of trial works without it.

---

## PART 7: First test (dummy mode, about 15 minutes)

**Run:** Test Run with session name `T01`.

| Check | If it fails |
|---|---|
| **The class loads:** no Python error at start | Copy the error message exactly and send it |
| **Participant ID used:** two runs with `T01` give the same order, `T02` a different one | If every ID gives the same order, SET_ID isn't setting RHYTHM.participant |
| **Practice:** 2 different rhythms | |
| **Main:** 24 rhythms, **each different**, first two easy | Same image every time? The image Source File Name isn't `@RHYTHM.image_file@` |
| **Each trial ends 15.5 s after the clicks start**, even if you tap a lot | Check the END formula |
| **R** repeats the same rhythm | |
| **Recalibration** appears after trial 12 | |

**In the lab (real tracker):** open the EDF in Data Viewer. Each trial should have:
- the variables `participant`, `block`, `trial_number`, `phrase_id`, `level`, `attempt`
- 16 interest areas `beat01` to `beat16`

If those are missing, the class couldn't send messages to the tracker; tell me.

---

## PART 8: Scoring afterwards

```bash
edf2asc T01.edf
```

```bash
python3 score_edf.py results T01.asc --audio-latency-ms 0
```

This gives `results/trials.csv`, `notes.csv` and `taps.csv`. With no tap-along block, timing is scored without a per-person offset correction.
