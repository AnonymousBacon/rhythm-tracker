# -*- coding: utf-8 -*-
"""Rhythm tapping task for SR Research Experiment Builder (EB).

This one file does two jobs:

1. Inside EB, it is the task's custom class (add it in the Library Manager under Custom Class).
   EB calls setup() once at the start of a session, and one prepare_...() method at the start
   of every trial. Those methods choose the phrase for the trial, set the image file name that
   the trial's display screen shows, and write the trial's variables and its 16 beat interest
   areas into the EyeLink data file (EDF). EB itself shows the image, plays clicks.wav and records
   every Space press, so every time stamp in the data comes from the EyeLink clock.

2. From a terminal, `python rhythm_task.py stimuli` writes the files EB loads from its library:
   one PNG per phrase, one interest-area (.ias) file per phrase, clicks.wav and tapalong.png.
   Run it once and import the files into EB's Library Manager. The phrases come from fixed seeds,
   so every computer and every Python version writes identical files.

The code runs under Python 2.7 and Python 3, because the Python version inside EB 2.4 isn't confirmed.

Ported from rhythm-trainer.html (seededRandom, the phrase format, the drawing and the clicks).
The difficulty levels, the bar lists and the trial-order rules come from the planning doc (11/30).
"""
from __future__ import division, print_function

import math
import os
import struct
import sys
import wave

try:  # sreb is EB's module for custom classes. It exists only inside EB.
    import sreb
    _Base = sreb.EBObject
except ImportError:
    _Base = object

# ═══ Fixed by the study design ═══════════════════════════════════════
BPM = 80
BEAT_MS = 60000.0 / BPM          # 750 ms
BARS = 4
BEATS = BARS * 4                 # 16 beats per phrase
COUNT_IN = 4                     # clicks before the first note
TRIAL_MS = 15500                 # EB's timer ends the trial this long after the audio starts

# Phrase IDs: 1-8 easy, 9-16 medium, 17-24 hard. 101 and 102 are the practice phrases (easy).
LEVEL_IDS = {"easy": list(range(1, 9)), "medium": list(range(9, 17)), "hard": list(range(17, 25))}
PRACTICE_IDS = [101, 102]

# One-bar patterns from the planning doc. Each bar adds to 4 beats.
# q/h/w = quarter/half/whole note, a trailing r = rest, ee = pair of eighth notes (1 beat).
EASY_BARS = ["q q q q", "h q q", "q q h", "h h", "q h q"]
MEDIUM_BARS = ["w", "qr q q q", "q q qr q", "h qr q", "qr q h", "q q hr"]
HARD_BARS = ["ee q q q", "q ee q q", "q q ee q", "q q q ee", "ee ee q q", "h ee q", "qr ee q q"]
LENGTH = {"q": 1, "h": 2, "w": 4}
NAME = {"q": "quarter", "h": "half", "w": "whole"}

# ═══ Screen layout (pixels on the EB display) ════════════════════════
# SCREEN_W and SCREEN_H must equal the display resolution set in the EB project.
SCREEN_W, SCREEN_H = 1920, 1080
LEFT = 192                       # x where beat 1's cell starts (clef and time signature sit left of it)
BEAT_PX = 100                    # width of one beat cell; 16 cells span x = 192..1792
END = LEFT + BEATS * BEAT_PX
STAFF_Y = SCREEN_H // 2
SCALE = 1.8                      # glyph size relative to rhythm-trainer.html
AOI_TOP, AOI_BOTTOM = STAFF_Y - 150, STAFF_Y + 100


# ═══ 1. Seeded random numbers (exact port of seededRandom in rhythm-trainer.html) ═══
_M32 = 0xFFFFFFFF


def _imul(a, b):
    """32-bit multiply, same bits as JavaScript's Math.imul."""
    return (a * b) & _M32


class SeededRandom(object):
    """Same sequence as the page's seededRandom(text), in Python 2 and 3."""

    def __init__(self, text):
        a = 0
        for ch in text:
            a = _imul(a ^ ord(ch), 2654435761)
        self.a = a

    def __call__(self):
        a = (self.a + 0x6D2B79F5) & _M32
        self.a = a
        t = _imul(a ^ (a >> 15), 1 | a)
        t = ((t + _imul(t ^ (t >> 7), 61 | t)) & _M32) ^ t
        return ((t ^ (t >> 14)) & _M32) / 4294967296.0


def _shuffle(rand, items):
    """Fisher-Yates shuffle in place, same steps as the page."""
    for i in range(len(items) - 1, 0, -1):
        j = int(rand() * (i + 1))
        items[i], items[j] = items[j], items[i]


def _pick(rand, items):
    return items[int(rand() * len(items))]


# ═══ 2. Phrases ══════════════════════════════════════════════════════
def level_of(phrase_id):
    for level, ids in LEVEL_IDS.items():
        if phrase_id in ids:
            return level
    return "easy"  # practice phrases


def make_phrase(phrase_id):
    """Returns {id, level, bars, symbols}. A symbol is {bar, beat, len, rest, type}.

    beat counts from 0 at the first downbeat. The second note of an eighth pair has beat x.5.
    Easy: 4 easy bars. Medium: 2-4 medium bars, the rest easy.
    Hard: 2-4 hard bars, the rest easy or medium.
    """
    level = level_of(phrase_id)
    rand = SeededRandom("phrase-%d" % phrase_id)
    if level == "easy":
        bars = [_pick(rand, EASY_BARS) for _ in range(BARS)]
    else:
        special = MEDIUM_BARS if level == "medium" else HARD_BARS
        other = EASY_BARS if level == "medium" else EASY_BARS + MEDIUM_BARS
        n_special = 2 + int(rand() * (BARS - 1))
        slots = list(range(BARS))
        _shuffle(rand, slots)
        chosen = slots[:n_special]
        bars = [_pick(rand, special) if b in chosen else _pick(rand, other) for b in range(BARS)]

    symbols, beat = [], 0.0
    for bar, pattern in enumerate(bars):
        for token in pattern.split():
            if token == "ee":
                for _ in range(2):
                    symbols.append({"bar": bar, "beat": beat, "len": 0.5, "rest": False, "type": "eighth"})
                    beat += 0.5
                continue
            rest = token.endswith("r")
            length = LENGTH[token[0]]
            symbols.append({"bar": bar, "beat": beat, "len": length, "rest": rest,
                            "type": NAME[token[0]] + (" rest" if rest else "")})
            beat += length
    assert beat == BEATS, "phrase %d has %s beats" % (phrase_id, beat)
    return {"id": phrase_id, "level": level, "bars": bars, "symbols": symbols}


def n_notes(phrase):
    return sum(1 for s in phrase["symbols"] if not s["rest"])


# ═══ 3. Trial order ══════════════════════════════════════════════════
def order_ok(levels):
    """levels is a list of 24 strings ("easy", "medium" or "hard"), one per trial in order.

    Returns True when the order follows the planning doc's four rules:
    (1) the first 2 trials are easy, (2) a hard trial is never followed by a hard trial,
    (3) each third (trials 1-8, 9-16, 17-24) has 2 or 3 trials of each level,
    (4) the last trial is not hard.
    """
    if len(levels) != 24:
        return False
    # (1) the first 2 trials are easy
    if levels[0] != "easy" or levels[1] != "easy":
        return False
    # (2) a hard trial is never followed by a hard trial
    for a, b in zip(levels, levels[1:]):
        if a == "hard" and b == "hard":
            return False
    # (3) each third has 2 or 3 trials of each level
    for start in (0, 8, 16):
        third = levels[start:start + 8]
        for lv in ("easy", "medium", "hard"):
            if not 2 <= third.count(lv) <= 3:
                return False
    # (4) the last trial is not hard
    return levels[-1] != "hard"


def make_order(participant, max_tries=200000):
    """Returns the 24 phrase IDs in this participant's order. The same ID always gives the same order."""
    rand = SeededRandom("order-" + participant)
    levels = ["easy"] * 8 + ["medium"] * 8 + ["hard"] * 8
    for _ in range(max_tries):
        _shuffle(rand, levels)
        if order_ok(levels):
            break
    else:
        raise RuntimeError("no valid order found in %d shuffles" % max_tries)
    pools = dict((lv, list(ids)) for lv, ids in LEVEL_IDS.items())
    for lv in ("easy", "medium", "hard"):
        _shuffle(rand, pools[lv])
    return [pools[lv].pop() for lv in levels]


# ═══ 4. Geometry: x positions and beat interest areas ════════════════
def symbol_x(sym):
    """Screen x of a symbol. A note sits in the middle of its beat cell; an eighth pair sits at
    the cell's quarter points; a whole rest is centred in its bar."""
    if sym["type"] == "eighth":
        return LEFT + (sym["beat"] + 0.25) * BEAT_PX
    if sym["type"] == "whole rest":
        return LEFT + (sym["beat"] + 2) * BEAT_PX
    return LEFT + (sym["beat"] + 0.5) * BEAT_PX


def beat_areas():
    """16 rectangles (id, left, top, right, bottom, label), one per beat, in screen pixels."""
    return [(b + 1, LEFT + b * BEAT_PX, AOI_TOP, LEFT + (b + 1) * BEAT_PX, AOI_BOTTOM, "beat%02d" % (b + 1))
            for b in range(BEATS)]


def write_ias(path):
    """Interest-area file in the tab-separated format EB and Data Viewer read."""
    with open(path, "w") as f:
        for ia in beat_areas():
            f.write("RECTANGLE\t%d\t%d\t%d\t%d\t%d\t%s\n" % ia)


# ═══ 5. Drawing (port of drawStaff and glyph in rhythm-trainer.html) ═
def _ellipse(cx, cy, rx, ry, deg=0.0, n=60):
    c, s = math.cos(math.radians(deg)), math.sin(math.radians(deg))
    pts = []
    for i in range(n):
        a = 2 * math.pi * i / n
        ex, ey = rx * math.cos(a), ry * math.sin(a)
        pts.append((cx + ex * c - ey * s, cy + ex * s + ey * c))
    return pts


def _font(size):
    from PIL import ImageFont
    for name in ("timesbd.ttf", "DejaVuSerif-Bold.ttf",
                 "/System/Library/Fonts/Supplemental/Times New Roman Bold.ttf"):
        try:
            return ImageFont.truetype(name, int(size))
        except (IOError, OSError):
            pass
    return ImageFont.load_default()


def draw_phrase(phrase, path, supersample=3):
    """Writes a SCREEN_W x SCREEN_H PNG of the phrase on one staff line. symbols=None draws an empty
    screen with a fixation cross (used for the tap-along block)."""
    from PIL import Image, ImageDraw
    ss = supersample
    img = Image.new("L", (SCREEN_W * ss, SCREEN_H * ss), 255)
    d = ImageDraw.Draw(img)
    u = SCALE * ss                               # one unit of the page's SVG, in supersampled px
    y = STAFF_Y * ss

    def X(px):                                   # screen px to supersampled px
        return px * ss

    def line(x1, y1, x2, y2, width):
        d.line([(x1, y1), (x2, y2)], fill=0, width=max(1, int(round(width))))

    def poly(pts, fill=0):
        d.polygon(pts, fill=fill)

    if phrase is None:                           # fixation cross
        cx = X(SCREEN_W // 2)
        line(cx - 20 * u, y, cx + 20 * u, y, 3 * u)
        line(cx, y - 20 * u, cx, y + 20 * u, 3 * u)
    else:
        hx = X(LEFT) - 70 * u                     # left edge of the page's header (clef + 4/4)
        line(hx + 10 * u, y, X(END), y, 1.5 * u)                      # staff line
        d.rectangle([hx + 16 * u, y - 12 * u, hx + 20 * u, y + 12 * u], fill=0)  # percussion clef
        d.rectangle([hx + 25 * u, y - 12 * u, hx + 29 * u, y + 12 * u], fill=0)
        font = _font(20 * u)
        for base in (y - 3 * u, y + 18 * u):                          # time signature 4/4
            try:
                d.text((hx + 44 * u, base), "4", fill=0, font=font, anchor="ls")
            except (TypeError, ValueError):
                d.text((hx + 44 * u, base - 15 * u), "4", fill=0, font=font)
        for b in range(1, BARS):                                      # barlines
            bx = X(LEFT + b * 4 * BEAT_PX)
            line(bx, y - 20 * u, bx, y + 20 * u, 1.5 * u)
        line(X(END) - 9 * u, y - 20 * u, X(END) - 9 * u, y + 20 * u, 1.5 * u)  # final barline
        d.rectangle([X(END) - 5 * u, y - 20 * u, X(END), y + 20 * u], fill=0)

        syms = phrase["symbols"]
        for i, sym in enumerate(syms):
            x = X(symbol_x(sym))
            t = sym["type"]
            if t in ("quarter", "eighth"):
                poly(_ellipse(x, y, 7 * u, 5 * u, -20))
                line(x + 6.5 * u, y - 2 * u, x + 6.5 * u, y - 38 * u, 1.5 * u)
                if t == "eighth" and sym["beat"] % 1 == 0:            # beam to the second eighth
                    x2 = X(symbol_x(syms[i + 1]))
                    d.rectangle([x + 5.75 * u, y - 38 * u, x2 + 7.25 * u, y - 33 * u], fill=0)
            elif t == "half":
                poly(_ellipse(x, y, 8 * u, 6 * u, -20))
                poly(_ellipse(x, y, 6 * u, 4 * u, -20), fill=255)
                line(x + 6.5 * u, y - 2 * u, x + 6.5 * u, y - 38 * u, 1.5 * u)
            elif t == "whole":
                poly(_ellipse(x, y, 10.25 * u, 6.75 * u))
                poly(_ellipse(x, y, 7.75 * u, 4.25 * u), fill=255)
            elif t == "whole rest":                                  # hangs below the line
                d.rectangle([x - 8 * u, y, x + 8 * u, y + 6 * u], fill=0)
            elif t == "half rest":                                   # sits on the line
                d.rectangle([x - 8 * u, y - 6 * u, x + 8 * u, y], fill=0)
            elif t == "quarter rest":                                # zigzag with a hook at the bottom
                pts = [(x - 2.5 * u, y - 15 * u), (x + 3.5 * u, y - 7.5 * u),
                       (x - 1.5 * u, y - 1 * u), (x + 4 * u, y + 6 * u)]
                p0, c1, c2, p3 = pts[-1], (x - 1 * u, y + 3 * u), (x - 5 * u, y + 8 * u), (x + 0.5 * u, y + 14 * u)
                for k in range(1, 13):                               # cubic Bezier, sampled
                    s = k / 12.0
                    pts.append(tuple((1 - s) ** 3 * p0[j] + 3 * (1 - s) ** 2 * s * c1[j]
                                     + 3 * (1 - s) * s * s * c2[j] + s ** 3 * p3[j] for j in (0, 1)))
                try:
                    d.line(pts, fill=0, width=int(round(2.2 * u)), joint="curve")
                except TypeError:                                    # old PIL has no joint argument
                    d.line(pts, fill=0, width=int(round(2.2 * u)))
                line(x + 3.5 * u, y - 7.5 * u, x - 1.5 * u, y - 1 * u, 4.5 * u)

    resample = getattr(Image, "LANCZOS", None) or getattr(Image, "ANTIALIAS")
    img.resize((SCREEN_W, SCREEN_H), resample).convert("RGB").save(path)


# ═══ 6. Clicks (port of the page's metronome: sine beep, 50 ms exponential decay) ═
def write_clicks(path, rate=44100):
    """clicks.wav: 4 count-in clicks then 16 beat clicks, 750 ms apart. The first click starts at
    sample 0, so the EDF message for the sound's start is the time of the first count-in click.
    Every 4th click (each downbeat) is 1500 Hz; the others are 1000 Hz."""
    n_clicks = COUNT_IN + BEATS
    total = int(rate * (n_clicks * BEAT_MS / 1000.0 + 0.1))
    buf = [0.0] * total
    dur, v0, v_end = 0.05, 0.67 * 0.45, 0.0001     # beep(ac, t, f, 0.05, 0.67) in the page
    for k in range(n_clicks):
        freq = 1500.0 if k % 4 == 0 else 1000.0
        start = int(round(k * BEAT_MS / 1000.0 * rate))
        for i in range(int(dur * rate)):
            t = i / float(rate)
            buf[start + i] = v0 * (v_end / v0) ** (t / dur) * math.sin(2 * math.pi * freq * t)
    frames = struct.pack("<%dh" % total, *[int(round(s * 32767)) for s in buf])
    w = wave.open(path, "wb")
    w.setnchannels(1)
    w.setsampwidth(2)
    w.setframerate(rate)
    w.writeframes(frames)
    w.close()


def write_stimuli(folder):
    """Writes every file EB needs into folder. Returns the list of file names."""
    if not os.path.isdir(folder):
        os.makedirs(folder)
    written = []
    rows = ["phrase_id,level,n_notes,bars"]
    for pid in sum([LEVEL_IDS[lv] for lv in ("easy", "medium", "hard")], []) + PRACTICE_IDS:
        phrase = make_phrase(pid)
        draw_phrase(phrase, os.path.join(folder, "phrase%03d.png" % pid))
        write_ias(os.path.join(folder, "phrase%03d.ias" % pid))
        written += ["phrase%03d.png" % pid, "phrase%03d.ias" % pid]
        rows.append("%d,%s,%d,%s" % (pid, phrase["level"], n_notes(phrase), " | ".join(phrase["bars"])))
    draw_phrase(None, os.path.join(folder, "tapalong.png"))
    write_clicks(os.path.join(folder, "clicks.wav"))
    with open(os.path.join(folder, "phrases.csv"), "w") as f:
        f.write("\n".join(rows) + "\n")
    return written + ["tapalong.png", "clicks.wav", "phrases.csv"]


# ═══ 7. The EB custom class ══════════════════════════════════════════
def _send(message):
    """Writes one message into the EDF through pylink, which EB's runtime includes.
    Returns False when no tracker connection exists (for example outside EB)."""
    try:
        import pylink
        pylink.getEYELINK().sendMessage(message)
        return True
    except Exception:
        return False


class RhythmTask(_Base):
    """Add one instance of this class to the EB project (named RHYTHM in BUILD.md).

    EB reads these attributes through references such as @RHYTHM.image_file@.
    """

    def __init__(self):
        _Base.__init__(self)
        self.participant = "P00"
        self.order = ""                  # the 24 phrase IDs, comma-separated, after setup()
        self.block = "main"              # "tapalong", "practice" or "main"
        self.trial_number = 0
        self.phrase_id = 0
        self.level = ""
        self.attempt = 1
        self.image_file = "tapalong.png"
        self.messages_sent = False       # True when the last trial's messages reached the EDF
        self._order = []
        self._attempts = {}
        self._count = {"practice": 0, "main": 0}
        self._repeat = False

    # EB uses get/set methods to read and write custom-class properties.
    def getImage_file(self):
        return self.image_file

    def getPhrase_id(self):
        return self.phrase_id

    def getLevel(self):
        return self.level

    def getAttempt(self):
        return self.attempt

    def getParticipant(self):
        return self.participant

    def setParticipant(self, value):
        self.participant = str(value)

    def getTrial_number(self):
        return self.trial_number

    def setup(self, participant=None):
        """Call once per session, before the first block. Returns the number of main trials.

        participant is optional: if EB doesn't show the parameter, set RHYTHM.participant to the
        session name with an UPDATE_ATTRIBUTE node first, and call setup() with no parameter."""
        if participant is not None and str(participant) != "":
            self.participant = str(participant)
        self._order = make_order(self.participant)
        self.order = ",".join(str(i) for i in self._order)
        self._attempts = {}
        self._count = {"practice": 0, "main": 0}
        self._repeat = False
        return len(self._order)

    def retry(self):
        """Call on the R (repeat) path, before Recycle Data Line: the next prepare_...() call
        shows the same phrase again instead of moving on. Only needed when prepare_practice() /
        prepare_trial() are called without a number."""
        self._repeat = True

    def _next(self, block, number, limit):
        """The trial number to use: the given one, or (no parameter) the next one in this block."""
        if number is not None and str(number) != "":
            n = int(number)
        elif self._repeat and self.block == block:
            n = self.trial_number
        else:
            n = min(self._count[block] + 1, limit)
        self._repeat = False
        self._count[block] = max(self._count[block], n)
        return n

    def prepare_tapalong(self):
        """Call as the first node of the tap-along trial."""
        self._prepare("tapalong", 1, 0, "tapalong.png")

    def prepare_practice(self, number=None):
        """Call as the first node of each practice trial. number is 1 or 2; leave it out to
        count 1, 2 automatically."""
        n = self._next("practice", number, len(PRACTICE_IDS))
        pid = PRACTICE_IDS[n - 1]
        self._prepare("practice", n, pid, "phrase%03d.png" % pid)

    def prepare_trial(self, trial_number=None):
        """Call as the first node of each main trial. trial_number is 1-24 (a data-source column);
        leave it out to count 1-24 automatically."""
        if not self._order:                      # setup() was never called
            self.setup()
        n = self._next("main", trial_number, len(self._order))
        pid = self._order[n - 1]
        self._prepare("main", n, pid, "phrase%03d.png" % pid)

    def _prepare(self, block, number, pid, image):
        key = (block, number)
        self._attempts[key] = self._attempts.get(key, 0) + 1   # a Recycle Data Line retry calls this again
        self.block, self.trial_number, self.phrase_id = block, number, pid
        self.level = level_of(pid) if pid else ""
        self.attempt = self._attempts[key]
        self.image_file = image
        msgs = ["!V TRIAL_VAR participant %s" % self.participant,
                "!V TRIAL_VAR block %s" % block,
                "!V TRIAL_VAR trial_number %d" % number,
                "!V TRIAL_VAR phrase_id %d" % pid,
                "!V TRIAL_VAR level %s" % (self.level or "none"),
                "!V TRIAL_VAR attempt %d" % self.attempt]
        if pid:
            msgs += ["!V IAREA RECTANGLE %d %d %d %d %d %s" % ia for ia in beat_areas()]
        self.messages_sent = all([_send(m) for m in msgs])


# ═══ 8. Terminal use ═════════════════════════════════════════════════
if __name__ == "__main__":
    args = sys.argv[1:]
    if args[:1] == ["stimuli"]:
        folder = args[1] if len(args) > 1 else os.path.join(os.path.dirname(os.path.abspath(__file__)), "stimuli")
        files = write_stimuli(folder)
        print("wrote %d files to %s" % (len(files), folder))
    elif args[:1] == ["order"] and len(args) == 2:
        ids = make_order(args[1])
        print(" ".join("%d(%s)" % (i, level_of(i)[0].upper()) for i in ids))
    else:
        print("usage: python rhythm_task.py stimuli [folder]\n       python rhythm_task.py order P01")
