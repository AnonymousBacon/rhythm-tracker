# Planned edits to the CS181AC planning doc

Each edit replaces the Before text with the After text. Everything else in the doc stays as it is.

## 1

**Before:** also includes eight-note pairs

**After:** also includes eighth-note pairs

## 2

**Before:** Difficulty comes from which note values a level allows, and no single standard difficulty score exists for rhythms this short, so we will also report each phrase’s syncopation score (Longuet-Higgins & Lee, 1984).

**After:** Each difficulty level (easy, medium, hard) is allowed a different set of bars, listed below. No standard difficulty score exists for rhythms this short, so we will also report each phrase’s syncopation score (Longuet-Higgins & Lee, 1984), which goes up every time a note starts on a weak beat and is held through, or followed by a rest on, a stronger beat.

## 3

**Before:** Our task will remove pitch and the keyboard search, so the reader only has to decode timing.

**After:** Our task will remove pitch and the need to look down at the keys, so the reader only has to read rhythm.

## 4

**Before:** and small leftward movements are within the tracker’s 0.5 degree error. A look-back requires a fixation to land on an earlier beat, which is a 3 degree cell. That makes look-backs measurable at our resolution.

**After:** and a small one can be smaller than the tracker’s 0.5 degree error. A look-back needs a fixation to land in the AOI of an earlier beat, and each beat’s AOI is 3 degrees wide, so the tracker can reliably tell when one happens.

## 5

**Before:** Skill is now a measured covariate instead.

**After:** Instead, we measure skill and control for it in the model.

## 6

**Before:** The order follows four rules so that a participant never faces a long run of hard phrases.

**After:** The order follows four rules so a participant never gets several hard phrases in a row.

## 7

**Before:** so difficulty is not tied to fatigue.

**After:** so hard phrases don’t pile up at the end, when people are most tired.

## 8

**Before:** Experiment Builder writes a message into the EyeLink data file (EDF) at the phrase display, at the metronome audio onset, and at every Space press. The EyeLink timestamps these messages on the same clock as the gaze samples. Gaze and taps therefore share one clock, and we no longer need the blink-plus-keystroke check.

**After:** It writes a message into the EyeLink data file (EDF) when the phrase appears, when the first metronome click plays, and at every Space press. The EyeLink stamps these messages with the same clock it uses for gaze samples, so taps and gaze are already on one clock and we no longer need the blink-plus-keystroke check.

## 9

**Before:** How gaze and taps are synchronized:

**After:** How gaze and taps are synced:

## 10

**Before:** A keyboard trigger loops back to itself after each press, so it records every tap without ending the trial. Pressing R repeats the phrase once (Recycle Data Line), and the EDF marks it as attempt 2.

**After:** The keyboard trigger in Experiment Builder connects back to itself, so each Space press is recorded and the trial keeps going. Pressing R reruns the phrase once using Experiment Builder’s Recycle Data Line option, and the EDF labels that run as attempt 2.

## 11

**Before:** The analysis works at 10 because each participant contributes 24 trials.

**After:** Even at 10 participants we have up to 240 trials, since each participant does 24.

## 12

**Before:** with an ASIO sound card so the metronome onset time is exact. If the lab PC has no ASIO card, we measure the audio delay with a flash-and-click test and subtract it.

**After:** with an ASIO sound card, which keeps the delay between Experiment Builder playing a click and the headphones sounding it small and fixed. If the lab PC has no ASIO card, we will send a screen flash and a click at the same moment, record both with a light sensor and a microphone, and subtract the gap between them.

## 13

**Before:** so each beat is 3 degrees wide.

**After:** so we can space the notes at 3 degrees of visual angle per beat.

## 14

**Before:** This tap-along block measures each participant’s timing offset and their motor timing.

**After:** This tap-along block measures how early or late each participant taps on average (their timing offset) and how much their taps vary (their tapping consistency).

## 15

**Before:** Motor timing is the standard deviation of tap timing in the 16-click tap-along block.

**After:** Tapping consistency is the standard deviation, in ms, of the participant’s tap offsets in the 16-click tap-along block.

## 16

**Before:** a 4-beat count-in plus 16 beats at 80 BPM is 15 seconds.

**After:** a 4-beat count-in plus 16 beats at 80 BPM is 15 seconds of clicks, and the trial timer runs 0.5 seconds past that to catch a late final tap.

## 17

**Before:** We therefore use one AOI per beat (16 per phrase), not one per symbol.

**After:** So we will use one AOI per beat (16 per phrase) instead of the one-per-symbol AOIs described above.

## 18

**Before:** the time the note should be tapped, which is the metronome audio onset plus 750 ms per beat (plus 375 ms for the second note of an eighth pair).

**After:** the time the note should be tapped, measured from the first count-in click. Each beat adds 750 ms, and the 4 count-in beats come first, so a note on beat 3 of bar 1 has its onset (4 + 2) × 750 = 4500 ms after the first click. The second note of an eighth pair adds another 375 ms.

## 19

**Before:** each note owns the time from halfway to the previous note to halfway to the next note. The tap closest to the onset inside that window is matched.

**After:** each note gets a time range that starts halfway between the previous note or rest and this note, and ends halfway between this note and the next note or rest. The tap closest to the onset inside that range is matched.

## 20

**Before:** the corrected distance between the tap and the onset in ms, capped at 187 ms.

**After:** the gap in ms between the matched tap and the note onset after the offset correction, capped at 187 ms.

## 21

**Before:** Accuracy (the regression outcome): the mean per-note error

**After:** Tapping error (the regression outcome and our accuracy measure): the mean per-note error

## 22

**Before:** Eye-hand span: at each matched tap, the beat of the fixation in progress minus the beat of the note being tapped. A value of 2 means the reader is looking 2 beats ahead. A trial’s eye-hand span is the median over its taps.

**After:** Eye-hand span (EHS): how many beats ahead of the tapped note the participant is looking. Each of the 16 beats has its own AOI, numbered 1 to 16 from left to right. At each matched tap, we find which beat’s AOI the current fixation is in and subtract the beat number of the note being tapped. For example, if a participant taps the note on beat 9 while fixating the AOI of beat 11, their EHS for that tap is 2 beats. A trial’s EHS is the median over its matched taps.

## 23

**Before:** a fixation of at least 100 ms on a beat at least 1 beat behind the beat the metronome is on. Consecutive fixations behind that beat count as one look-back. We report look-backs per trial (every phrase has 16 beats).

**After:** a fixation of at least 100 ms in the AOI of a beat at least 1 beat behind the beat the metronome is currently playing. For example, if the metronome is on beat 10 and the participant fixates the AOI of beat 8 for 150 ms, that is a look-back. Two or more of these fixations in a row count as one look-back. We report look-backs per trial, and every phrase has 16 beats, so trials compare directly.

## 24

**Before:** y = beat position being looked at, with metronome ticks and key presses shown as a diagonal line.

**After:** y = the beat whose AOI is being looked at. The metronome is a diagonal line (beat 1 at time 1, beat 2 at time 2, and so on), and each Space press is a dot.

## 25

**Before:** + self-reported skill + motor timing + trial position + (1 | participant). The random intercept gives each participant their own baseline accuracy.

**After:** + self-reported skill + tapping consistency + trial number (1-24) + (1 | participant). The (1 | participant) term is a random intercept: it gives each participant their own baseline error, so a participant who taps worse overall is not mistaken for an EHS effect.
