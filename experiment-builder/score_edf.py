#!/usr/bin/env python3
"""Scores the rhythm task from EyeLink data files and writes trials.csv, notes.csv and taps.csv.

Input: .asc files. Convert each participant's .edf with SR Research's edf2asc tool (it comes with
the EyeLink Developers Kit), for example:  edf2asc P01.edf

Every time comes from the EDF, so taps, audio and gaze are on the same EyeLink clock:
  AUDIO_ONSET  the message EB writes when clicks.wav starts (the first count-in click)
  TAP          the message EB writes on every Space press
  !V TRIAL_VAR / !V IAREA  the messages rhythm_task.py writes at the start of each trial

Usage:  python3 score_edf.py OUT_FOLDER data/*.asc [--audio-latency-ms 0] [--window-ms 100]

Scoring follows rhythm-trainer.html's score() exactly; the corrected error, cap, misses and
exclusions follow the planning doc (11/30).
"""
import argparse
import csv
import math
import os
import statistics

from rhythm_task import BEAT_MS, BEATS, COUNT_IN, beat_areas, make_phrase, symbol_x

CAP_MS = 187.0  # per-note error cap; a missed note scores this


# ═══ Reading the .asc file ═══════════════════════════════════════════
def read_trials(path):
    """Returns one dict per trial: vars (from !V TRIAL_VAR), audio_onset, taps (EDF ms)."""
    trials, cur = [], None
    with open(path, errors="replace") as f:
        for line in f:
            if not line.startswith("MSG"):
                continue
            parts = line.split(None, 2)
            if len(parts) < 3:
                continue
            t, text = float(parts[1]), parts[2].strip()
            first, _, rest = text.partition(" ")
            if first.lstrip("-").isdigit() and rest:     # "MSG time offset text": real time = time - offset
                t -= float(first)
                text = rest
            if text.startswith("TRIALID"):
                cur = {"vars": {}, "audio_onset": None, "taps": [], "trialid": text}
                trials.append(cur)
            elif cur is None:
                continue
            elif text.startswith("!V TRIAL_VAR "):
                bits = text.split(None, 3)
                if len(bits) == 4:
                    cur["vars"][bits[2]] = bits[3]
            elif text == "AUDIO_ONSET" and cur["audio_onset"] is None:
                cur["audio_onset"] = t
            elif text == "TAP":
                cur["taps"].append(t)
            elif text.startswith("TRIAL_RESULT"):
                cur = None
    return trials


# ═══ Scoring (port of score() in rhythm-trainer.html) ════════════════
def score(symbols, taps, window_ms):
    """taps are ms from the first downbeat. Returns (results per symbol, info per tap)."""
    tap_info = [{"symbol": None, "role": "count-in" if t < -BEAT_MS / 2 else "extra"} for t in taps]
    results = []
    for i, sym in enumerate(symbols):
        at = sym["beat"] * BEAT_MS
        prev_len = symbols[i - 1]["len"] if i > 0 else 1
        zone_start, zone_end = at - prev_len * BEAT_MS / 2, at + sym["len"] * BEAT_MS / 2
        zone = [k for k, t in enumerate(taps) if zone_start <= t < zone_end]
        for k in zone:
            tap_info[k]["symbol"] = i
        base = {"expected_ms": None if sym["rest"] else at, "zone_start_ms": zone_start,
                "zone_end_ms": zone_end, "tap_ms": None, "offset_ms": None, "tap_index": None}
        if sym["rest"]:
            results.append(dict(base, verdict="tapped in rest" if zone else "ok", extra_taps=len(zone)))
            continue
        if not zone:
            results.append(dict(base, verdict="missed", extra_taps=0))
            continue
        best = min(zone, key=lambda k: abs(taps[k] - at))   # first of equals, like the page
        tap_info[best]["role"] = "matched"
        offset = taps[best] - at                             # negative = early
        verdict = "on" if abs(offset) <= window_ms else ("early" if offset < 0 else "late")
        results.append(dict(base, tap_ms=taps[best], offset_ms=offset, tap_index=best,
                            verdict=verdict, extra_taps=len(zone) - 1))
    return results, tap_info


TAPALONG = [{"bar": b // 4, "beat": float(b), "len": 1, "rest": False, "type": "quarter"} for b in range(BEATS)]


def sd(values):
    return statistics.stdev(values) if len(values) > 1 else None


def r1(v):
    return None if v is None else round(v, 1)


# ═══ One participant file ════════════════════════════════════════════
def score_file(path, window_ms, latency_ms):
    trials = read_trials(path)
    stem = os.path.splitext(os.path.basename(path))[0]

    # Tap-along first: its median offset corrects every later note (planning doc, "Timing offset correction").
    median_offset, motor_sd = 0.0, None
    for tr in trials:
        if tr["vars"].get("block") == "tapalong" and tr["audio_onset"] is not None:
            downbeat = tr["audio_onset"] + latency_ms + COUNT_IN * BEAT_MS
            res, _ = score(TAPALONG, [t - downbeat for t in tr["taps"]], window_ms)
            offs = [r["offset_ms"] for r in res if r["offset_ms"] is not None]
            if offs:
                median_offset, motor_sd = statistics.median(offs), sd(offs)

    trial_rows, note_rows, tap_rows = [], [], []
    for tr in trials:
        v = tr["vars"]
        block = v.get("block", "")
        if tr["audio_onset"] is None or block not in ("tapalong", "practice", "main"):
            continue
        pid = int(v.get("phrase_id", 0))
        symbols = TAPALONG if block == "tapalong" else make_phrase(pid)["symbols"]
        downbeat = tr["audio_onset"] + latency_ms + COUNT_IN * BEAT_MS
        taps = [t - downbeat for t in tr["taps"]]
        res, info = score(symbols, taps, window_ms)
        keys = {"participant": v.get("participant", stem), "file": stem, "block": block,
                "trial_number": v.get("trial_number", ""), "phrase_id": pid,
                "level": v.get("level", ""), "attempt": v.get("attempt", "")}

        errors = []
        for i, (sym, r) in enumerate(zip(symbols, res)):
            err = None
            if not sym["rest"]:
                err = CAP_MS if r["offset_ms"] is None else min(abs(r["offset_ms"] - median_offset), CAP_MS)
                errors.append(err)
            cell = int(sym["beat"])
            note_rows.append(dict(keys, symbol_index=i, bar=sym["bar"] + 1, beat=sym["beat"], type=sym["type"],
                                  is_rest=sym["rest"], verdict=r["verdict"], expected_ms=r1(r["expected_ms"]),
                                  expected_edf=r1(None if r["expected_ms"] is None else downbeat + r["expected_ms"]),
                                  tap_ms=r1(r["tap_ms"]), tap_edf=r1(None if r["tap_index"] is None else tr["taps"][r["tap_index"]]),
                                  offset_ms=r1(r["offset_ms"]), corrected_error_ms=r1(err),
                                  extra_taps=r["extra_taps"], zone_start_ms=r1(r["zone_start_ms"]),
                                  zone_end_ms=r1(r["zone_end_ms"]), beat_cell=cell + 1,
                                  x_px=r1(symbol_x(sym)), aoi_left_px=beat_areas()[cell][1],
                                  aoi_right_px=beat_areas()[cell][3]))
        for k, t in enumerate(taps):
            s = info[k]["symbol"]
            exp = None if s is None else res[s]["expected_ms"]
            tap_rows.append(dict(keys, tap_index=k, t_ms=r1(t), edf_time=r1(tr["taps"][k]), role=info[k]["role"],
                                 symbol_index=s, expected_ms=r1(exp), offset_ms=r1(None if exp is None else t - exp)))

        n = sum(1 for s in symbols if not s["rest"])
        offs = [r["offset_ms"] for r in res if r["offset_ms"] is not None]
        n_taps = sum(1 for i in info if i["role"] != "count-in")
        count = lambda verdict: sum(1 for r in res if r["verdict"] == verdict)
        hits = sum(1 for r in res if r["offset_ms"] is not None and abs(r["offset_ms"] - median_offset) <= 100)
        reasons = []
        if n_taps < 0.25 * n:
            reasons.append("fewer than 25% of notes tapped")
        if n_taps > 2 * n:
            reasons.append("more than twice as many taps as notes")
        mean_err = sum(errors) / len(errors)
        trial_rows.append(dict(keys, audio_onset_edf=r1(tr["audio_onset"]), downbeat_edf=r1(downbeat),
                               n_notes=n, n_taps=n_taps, on=count("on"), early=count("early"), late=count("late"),
                               missed=count("missed"), extra=sum(1 for i in info if i["role"] == "extra"),
                               rest_errors=count("tapped in rest"),
                               mean_offset_ms=r1(sum(offs) / len(offs)) if offs else None, sd_offset_ms=r1(sd(offs)),
                               mean_error_ms=r1(mean_err), log_mean_error=round(math.log(mean_err), 4) if mean_err > 0 else None,
                               hit_rate=round(hits / n, 3), tapalong_median_offset_ms=r1(median_offset),
                               tapalong_sd_ms=r1(motor_sd), excluded=bool(reasons), exclude_reason="; ".join(reasons)))
    return trial_rows, note_rows, tap_rows


def write_csv(path, rows):
    cols = []
    for r in rows:
        cols += [c for c in r if c not in cols]
    with open(path, "w", newline="") as f:
        w = csv.DictWriter(f, fieldnames=cols)
        w.writeheader()
        w.writerows(rows)


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("out")
    p.add_argument("asc", nargs="+")
    p.add_argument("--window-ms", type=float, default=100, help="on-time window, ± ms (default 100)")
    p.add_argument("--audio-latency-ms", type=float, default=0,
                   help="measured delay from the AUDIO_ONSET message to sound leaving the headphones")
    a = p.parse_args()
    os.makedirs(a.out, exist_ok=True)
    tables = {"trials": [], "notes": [], "taps": []}
    for path in a.asc:
        t, n, k = score_file(path, a.window_ms, a.audio_latency_ms)
        tables["trials"] += t
        tables["notes"] += n
        tables["taps"] += k
        print("%s: %d trials" % (os.path.basename(path), len(t)))
    for name, rows in tables.items():
        write_csv(os.path.join(a.out, name + ".csv"), rows)
    print("wrote trials.csv, notes.csv, taps.csv to", a.out)


if __name__ == "__main__":
    main()
