(function () {
  let e = (e) => (e > 1e-6 ? 20 * Math.log10(e) : -120),
    t = (e) => 69 + 12 * Math.log2(e / 440),
    n = (e) => 440 * 2 ** ((e - 69) / 12);
  function r(e, t, n, r, i) {
    let a = 0,
      o = 0;
    return {
      step(s) {
        let c = e * s + a;
        return (a = t * s - r * c + o), (o = n * s - i * c), c;
      },
      reset() {
        (a = 0), (o = 0);
      },
    };
  }
  function i(e, t, n = Math.SQRT1_2) {
    let i = (2 * Math.PI * e) / t,
      a = Math.cos(i),
      o = Math.sin(i) / (2 * n),
      s = 1 + o;
    return r(
      (1 - a) / 2 / s,
      (1 - a) / s,
      (1 - a) / 2 / s,
      (-2 * a) / s,
      (1 - o) / s,
    );
  }
  function a(e, t, n) {
    let i = (2 * Math.PI * e) / t,
      a = Math.cos(i),
      o = Math.sin(i) / (2 * n),
      s = 1 + o;
    return r(1 / s, (-2 * a) / s, 1 / s, (-2 * a) / s, (1 - o) / s);
  }
  var o = class {
      constructor(e) {
        (this.n = e),
          (this.cos = new Float64Array(e / 2)),
          (this.sin = new Float64Array(e / 2));
        for (let t = 0; t < e / 2; t++)
          (this.cos[t] = Math.cos((-2 * Math.PI * t) / e)),
            (this.sin[t] = Math.sin((-2 * Math.PI * t) / e));
        this.rev = new Uint32Array(e);
        for (let t = 0, n = 0; t < e; t++) {
          this.rev[t] = n;
          let r = e >> 1;
          for (; n & r; r >>= 1) n ^= r;
          n ^= r;
        }
      }
      run(e, t) {
        let n = this.n;
        for (let r = 0; r < n; r++) {
          let n = this.rev[r];
          if (r < n) {
            let i = e[r];
            (e[r] = e[n]), (e[n] = i), (i = t[r]), (t[r] = t[n]), (t[n] = i);
          }
        }
        for (let r = 2; r <= n; r <<= 1) {
          let i = r >> 1,
            a = n / r;
          for (let o = 0; o < n; o += r)
            for (let n = 0; n < i; n++) {
              let r = this.cos[n * a],
                s = this.sin[n * a],
                c = o + n,
                l = c + i,
                u = e[l] * r - t[l] * s,
                d = e[l] * s + t[l] * r;
              (e[l] = e[c] - u), (t[l] = t[c] - d), (e[c] += u), (t[c] += d);
            }
        }
      }
    },
    s = class {
      constructor(e, t) {
        (this.W = e),
          (this.fs = t),
          (this.N = 2 ** Math.ceil(Math.log2(e * 2))),
          (this.fft = new o(this.N)),
          (this.re = new Float64Array(this.N)),
          (this.im = new Float64Array(this.N)),
          (this.nsdf = new Float64Array(e)),
          (this.maxLag = -1);
      }
      _nsdf(e, t) {
        let n = this.W,
          r = this.N,
          i = this.re,
          a = this.im,
          o = this.nsdf,
          s = 0;
        for (let t = 0; t < n; t++)
          (i[t] = e[t]), (a[t] = 0), (s += e[t] * e[t]);
        if (!(s > 0)) return -1;
        for (let e = n; e < r; e++) (i[e] = 0), (a[e] = 0);
        this.fft.run(i, a);
        for (let e = 0; e < r; e++)
          (i[e] = i[e] * i[e] + a[e] * a[e]), (a[e] = 0);
        this.fft.run(i, a);
        let c = 1 / r,
          l = 2 * s;
        o[0] = 1;
        let u = Math.min(n - 2, Math.ceil(this.fs / t));
        for (let t = 1; t <= u + 1 && t < n; t++)
          (l -= e[t - 1] * e[t - 1] + e[n - t] * e[n - t]),
            (o[t] = l > 1e-12 ? (2 * i[t] * c) / l : 0);
        return u;
      }
      _refine(e) {
        let t = this.nsdf,
          n = t[e - 1],
          r = t[e],
          i = t[e + 1] ?? r,
          a = n - 2 * r + i,
          o = a === 0 ? 0 : (0.5 * (n - i)) / a;
        return {
          lag: e + Math.max(-1, Math.min(1, o)),
          value: r - 0.25 * (n - i) * o,
        };
      }
      near(e, t, n = 0.7) {
        let r = t * 2 ** (-n / 12);
        return (
          (this.maxLag = this._nsdf(e, r * 0.97)),
          this.maxLag < 0 ? null : this.again(t, n)
        );
      }
      again(e, t = 0.7) {
        if (!(this.maxLag > 0)) return null;
        let n = e * 2 ** (-t / 12),
          r = e * 2 ** (t / 12),
          i = this.nsdf,
          a = Math.max(2, Math.floor(this.fs / r)),
          o = Math.min(this.maxLag, Math.ceil(this.fs / n)),
          s = -1;
        for (let e = a; e <= o; e++)
          i[e] >= i[e - 1] &&
            i[e] >= (i[e + 1] ?? -1 / 0) &&
            (s < 0 || i[e] > i[s]) &&
            (s = e);
        if (s < 0 || i[s] <= 0) return null;
        let c = this._refine(s),
          l = this.fs / c.lag;
        return l < n * 0.995 || l > r * 1.005
          ? null
          : { hz: l, clarity: Math.min(1, c.value) };
      }
      find(e, t, n) {
        let r = this.nsdf,
          i = (this.maxLag = this._nsdf(e, t));
        if (i < 0) return null;
        let a = Math.max(2, Math.floor(this.fs / n)),
          o = -1 / 0,
          s = [],
          c = !1,
          l = -1;
        for (let e = 1; e <= i; e++)
          r[e - 1] < 0 && r[e] >= 0
            ? ((c = !0), (l = e))
            : r[e - 1] >= 0 &&
              r[e] < 0 &&
              (c && l >= a && (s.push(l), r[l] > o && (o = r[l])), (c = !1)),
            c && r[e] > r[l] && (l = e);
        if (
          (c && l >= a && l < i && (s.push(l), r[l] > o && (o = r[l])),
          !s.length || o <= 0)
        )
          return null;
        let u = 0.9 * o,
          d = s.find((e) => r[e] >= u),
          f = this._refine(d);
        return { hz: this.fs / f.lag, clarity: Math.min(1, f.value) };
      }
    };
  function c(e) {
    if (!e.length) return NaN;
    let t = [...e].sort((e, t) => e - t),
      n = t.length >> 1;
    return t.length % 2 ? t[n] : (t[n - 1] + t[n]) / 2;
  }
  let l = { strict: 10, normal: 20, lenient: 35 },
    u = { strict: 50, normal: 80, lenient: 120 };
  var d = class e {
    constructor() {
      (this.t = []), (this.b = []);
    }
    add(e, t) {
      let n = this.t.length;
      if (n && e <= this.t[n - 1] + 1e-6) {
        this.b[n - 1] = t;
        return;
      }
      this.t.push(e), this.b.push(t);
    }
    get empty() {
      return this.t.length === 0;
    }
    toJSON() {
      return { t: this.t, b: this.b };
    }
    static from({ t = [], b: n = [] } = {}) {
      let r = new e();
      return (r.t = [...t]), (r.b = [...n]), r;
    }
    _slope(e) {
      let t = this.t,
        n = this.b;
      if (t.length < 2) return 2;
      let r = Math.max(1, Math.min(t.length - 1, e));
      return (n[r] - n[r - 1]) / (t[r] - t[r - 1] || 1e-6);
    }
    beatAt(e) {
      let t = this.t,
        n = this.b,
        r = t.length;
      if (!r) return NaN;
      if (e <= t[0]) return n[0] + (e - t[0]) * this._slope(1);
      if (e >= t[r - 1]) return n[r - 1] + (e - t[r - 1]) * this._slope(r - 1);
      let i = 0,
        a = r - 1;
      for (; a - i > 1; ) {
        let n = (i + a) >> 1;
        t[n] <= e ? (i = n) : (a = n);
      }
      return n[i] + (n[a] - n[i]) * ((e - t[i]) / (t[a] - t[i] || 1e-9));
    }
    timeAt(e) {
      let t = this.t,
        n = this.b,
        r = t.length;
      if (!r) return NaN;
      if (e <= n[0]) return t[0] + (e - n[0]) / this._slope(1);
      if (e >= n[r - 1]) return t[r - 1] + (e - n[r - 1]) / this._slope(r - 1);
      let i = 0,
        a = r - 1;
      for (; a - i > 1; ) {
        let t = (i + a) >> 1;
        n[t] <= e ? (i = t) : (a = t);
      }
      return t[i] + (t[a] - t[i]) * ((e - n[i]) / (n[a] - n[i] || 1e-9));
    }
  };
  let f = 0.005,
    p = 1536,
    m = 0.01,
    h = 0.5,
    g = 0.75,
    _ = 0.15,
    v = 0.4,
    y = [12, 19.02, 24],
    b = 0.7,
    x = 0.2,
    S = 0.005,
    C = 0.7,
    w = 0.02,
    T = 0.05,
    E = 0.04,
    D = 0.5,
    O = 0.021,
    k = 0.8,
    A = 0.6,
    j = 0.45,
    M = 0.25,
    ee = 0.12,
    N = 0.5,
    P = n,
    F = [];
  for (let e = 96; e <= p; e = Math.round(e * 1.2)) F.push(e);
  function I(e, t) {
    let n = Math.ceil((2.5 * t) / P(e - 5));
    return F.find((e) => e >= n) ?? p;
  }
  function L({
    samples: e,
    rate: t,
    t0: n,
    targets: r,
    clock: i,
    latency: a = 0,
    latencyFrom: o = `take`,
    tolerance: s = l.normal,
    windowMs: d = u.normal,
    clicks: f = [],
    debugClaims: p = !1,
  }) {
    if (!r.length || !e?.length) {
      let e = z(r, i, a, d);
      return { verdicts: e.map(te), windows: e.map(B), latency: a };
    }
    let m = ne(
        e,
        t,
        f.map((e) => e.freq),
      ),
      h = se(m, t, Math.max(...r.map((e) => e.midi)) + 13),
      g = de(ce(h, n, Math.min(...r.map((e) => e.midi))), r, i, a, o),
      _ = z(r, i, g.at, d),
      v = re(m, t, n, U(_)),
      y = ie(v.db),
      b = Math.min(-35, Math.max(-65, y + 10)),
      x = pe(h, t, n, _, U(_), H(_), b);
    he(x, U(_), H(_), b);
    let S = oe(m, t, n, _),
      C = ae(v.db),
      w = f.filter((e) => Number.isFinite(e.time)).map((e) => e.time),
      T = (e) => {
        let t = e === g.at ? _ : z(r, i, e, d),
          n = o === `take` ? a : e,
          l = Se(
            v,
            x,
            S,
            b,
            C,
            w.map((e) => e + n),
          );
        $ = p ? [] : null;
        let u = Ee(t, l, x),
          f = $;
        $ = null;
        let { verdicts: m, deltas: h } = Oe(t, u, l, x, v, s),
          y = [];
        return (
          m.forEach((e, t) => {
            (e.pitch === `in` || e.pitch === `sharp` || e.pitch === `flat`) &&
              y.push(h[t]);
          }),
          {
            L: e,
            notes: t,
            cands: l,
            claims: f,
            verdicts: m,
            deltas: h,
            lean: y.length >= 3 ? c(y) : 0,
          }
        );
      },
      E = T(g.at);
    (g.at !== a || o === `guess`) &&
      Math.abs(E.lean) >= 0.005 &&
      (E = T(E.L + E.lean));
    let { L: D, notes: O, verdicts: k, deltas: A } = E,
      j = R(D + E.lean, a, o);
    return (
      j !== D &&
        k.forEach((e, t) => {
          if (!Number.isFinite(A[t])) return;
          let n = A[t] + D - j;
          (e.onsetMs = Math.round(n * 1e3)), (e.timing = V(O[t], n));
        }),
      {
        verdicts: k,
        windows: O.map(B),
        latency: j,
        debug: {
          frames: x,
          cands: E.cands,
          gate: b,
          claims: E.claims,
          env: v,
          place: g,
          lean: E.lean,
          at: D,
        },
      }
    );
  }
  function R(e, t, n) {
    if (n === `guess`) return e;
    let r = e - t,
      i = r * Math.max(0, Math.min(1, (Math.abs(r) - E) / (0.08 - E)));
    return n === `take` && (i = Math.max(-0.2, Math.min(x, i))), i ? t + i : t;
  }
  function z(e, t, n, r) {
    let i = r / 1e3;
    return e.map((e) => {
      let r = t.timeAt(e.beat) + n,
        a = Math.max(t.timeAt(e.endBeat) + n, r + 0.03),
        o = e.prevBeat == null ? null : t.timeAt(e.prevBeat) + n,
        s = e.nextBeat == null ? null : t.timeAt(e.nextBeat) + n,
        c = o == null ? 1 / 0 : r - o,
        l = s == null ? 1 / 0 : s - r;
      return {
        g: e,
        at: r,
        end: a,
        prevAt: o,
        nextAt: s,
        gapPrev: c,
        gapNext: l,
        midi: e.midi,
        early: Math.min(i, j * c),
        late: Math.min(i, j * (Number.isFinite(l) ? l : a - r)),
      };
    });
  }
  let B = (e) => ({ early: e.early, late: e.late }),
    te = (e) => ({
      i: e.g.i,
      timing: `missed`,
      pitch: `missed`,
      onsetMs: null,
      cents: null,
      playedMidi: null,
    }),
    V = (e, t) => (t < -e.early ? `early` : t > e.late ? `late` : `on`);
  function H(e) {
    let t = e
        .map((t, n) => {
          let r = n > 0 ? e[n - 1].midi : t.g.prevMidi;
          return {
            from: t.at - _,
            to: (t.nextAt ?? t.end) + _,
            midi: t.midi,
            repeat: r != null && Math.abs(r - t.midi) < 0.5,
          };
        })
        .sort((e, t) => e.from - t.from),
      n = 0;
    return (e) => {
      for (; n < t.length && t[n].to < e - 2; ) n++;
      let r = [];
      for (let i = n; i < t.length && t[i].from <= e; i++)
        t[i].to >= e && r.push(t[i]);
      return r;
    };
  }
  function U(e) {
    let t = H(e),
      n = Math.min(...e.map((e) => e.midi));
    return (e, r = n) => {
      let i = 1 / 0;
      for (let n of t(e)) n.midi < i && (i = n.midi);
      return Number.isFinite(i) ? i : r;
    };
  }
  function ne(e, t, n) {
    let r = new Float32Array(e.length),
      i = 0,
      o = 0;
    for (let t = 0; t < e.length; t++) {
      let n = e[t],
        a = n - i + 0.995 * o;
      (i = n), (o = a), (r[t] = a);
    }
    for (let e of new Set(n.filter((e) => e > 50 && e < t * 0.45))) {
      let n = a(e, t, 6);
      for (let e = 0; e < r.length; e++) r[e] = n.step(r[e]);
    }
    return r;
  }
  function re(t, n, r, i) {
    let a = Math.max(8, Math.round(n * 0.0025)),
      o = Math.floor(t.length / a),
      s = new Float64Array(o + 1);
    for (let e = 0; e < o; e++) {
      let n = 0;
      for (let r = e * a; r < (e + 1) * a; r++) n += t[r] * t[r];
      s[e + 1] = s[e] + n / a;
    }
    let c = a / n,
      l = (e) => r + (e + 0.5) * c,
      u = new Float32Array(o);
    for (let t = 0; t < o; t++) {
      let n = 1 / P(i(l(t))),
        r = Math.max(1, Math.min(10, Math.round((1.1 * n) / c / 2))),
        a = Math.max(0, t - r),
        d = Math.min(o, t + r + 1);
      u[t] = e(Math.sqrt((s[d] - s[a]) / (d - a)));
    }
    return { db: u, dt: c, t0: r + 0.5 * c, n: o, time: l };
  }
  function ie(e) {
    let t = Array.from(e)
      .filter(Number.isFinite)
      .sort((e, t) => e - t);
    return t.length ? t[Math.floor(t.length * 0.1)] : -80;
  }
  function ae(e) {
    let t = Array.from(e)
      .filter(Number.isFinite)
      .sort((e, t) => e - t);
    return t.length ? t[Math.floor(t.length * 0.9)] : -20;
  }
  let W = (e, t) =>
    Math.max(0, Math.min(e.n - 1, Math.round((t - e.t0) / e.dt)));
  function oe(e, t, n, r) {
    let i = 2 ** Math.round(Math.log2(t * O)),
      a = Math.max(1, Math.round(t * f)),
      s = new o(i),
      c = new Float64Array(i),
      l = new Float64Array(i),
      u = new Float64Array(i);
    for (let e = 0; e < i; e++)
      u[e] = 0.5 - 0.5 * Math.cos((2 * Math.PI * e) / i);
    let d = Math.max(1, Math.floor((250 * i) / t)),
      p = Math.min(i / 2 - 1, Math.ceil((8e3 * i) / t)),
      m = Math.min(...r.map((e) => e.at)) - A - 0.1,
      h = Math.max(...r.map((e) => Math.max(e.end, e.nextAt ?? 0))) + A,
      g = Math.max(i / 2, Math.floor((m - n) * t)),
      _ = Math.min(e.length - i / 2, Math.ceil((h - n) * t)),
      v = Math.max(0, Math.floor((_ - g) / a)),
      y = new Float64Array(v),
      b = new Float32Array(v),
      x = null,
      S = new Float64Array(p - d + 1),
      C = 1e-4 * i;
    for (let r = 0; r < v; r++) {
      let o = g + r * a;
      for (let t = 0; t < i; t++) (c[t] = e[o - i / 2 + t] * u[t]), (l[t] = 0);
      s.run(c, l);
      let f = 0;
      for (let e = d; e <= p; e++) {
        let t = Math.log(C + Math.hypot(c[e], l[e]));
        if (x) {
          let n = t - x[e - d];
          n > 0 && (f += n);
        }
        S[e - d] = t;
      }
      (x ||= new Float64Array(S.length)),
        x.set(S),
        (y[r] = n + o / t),
        (b[r] = r ? f / (p - d + 1) : 0);
    }
    return { t: y, v: b, n: v };
  }
  function se(e, t, n) {
    let r = Math.max(1, Math.min(4, Math.floor(t / (P(n) * 8))));
    r === 3 && (r = 2);
    let a = t / r,
      o = e;
    if (r > 1) {
      let n = (0.4 * a) / 2,
        s = i(n, t, 0.54),
        c = i(n, t, 1.31);
      o = new Float32Array(Math.floor(e.length / r));
      for (let t = 0, n = 0; t < e.length; t++) {
        let i = c.step(s.step(e[t]));
        t % r === r - 1 && n < o.length && (o[n++] = i);
      }
    }
    return { x: o, aRate: a, decim: r, hiMidi: n };
  }
  function ce(n, r, a) {
    let { hiMidi: o } = n,
      { x: c, aRate: l } = n;
    if (l >= P(o) * 8) {
      let e = ((l / 2) * 0.4) / 2,
        t = i(e, l, 0.54),
        n = i(e, l, 1.31),
        r = new Float32Array(c.length >> 1);
      for (let e = 0, i = 0; e < c.length; e++) {
        let a = n.step(t.step(c[e]));
        e & 1 && i < r.length && (r[i++] = a);
      }
      (c = r), (l /= 2);
    }
    let u = I(a, l),
      d = Math.max(1, Math.round(l * 0.01)),
      f = c.length >= u ? Math.floor((c.length - u) / d) + 1 : 0,
      p = new Float32Array(f);
    for (let t = 0; t < f; t++) {
      let n = 0;
      for (let e = t * d, r = e + u; e < r; e++) n += c[e] * c[e];
      p[t] = e(Math.sqrt(n / u));
    }
    let m = Math.min(-35, Math.max(-65, ie(p) + 10)),
      h = new Float32Array(f).fill(NaN),
      _ = new s(u, l),
      v = P(a - 5 - 2),
      y = Math.min(l / 2.5, P(o));
    for (let e = 0; e < f; e++) {
      if (p[e] < m) continue;
      let n = _.find(c.subarray(e * d, e * d + u), v, y);
      n && n.clarity >= g && (h[e] = t(n.hz));
    }
    return { t0: r + u / 2 / l, hop: d / l, n: f, midi: h };
  }
  function le(e) {
    let t = [],
      { midi: n, n: r } = e,
      i = NaN,
      a = 0;
    for (let o = 0; o < r; o++) {
      let s = n[o];
      if (Number.isNaN(s)) {
        ++a > 2 && (i = NaN);
        continue;
      }
      if (((a = 0), Math.abs(s - i) < C)) continue;
      let c = Math.round(s),
        l = o + 1;
      for (; l < r && Number.isNaN(n[l]) && l - o <= 2; ) l++;
      l < r &&
        Math.abs(n[l] - c) < C &&
        ((i = c), t.push({ t: e.t0 + o * e.hop, semi: c }));
    }
    return t;
  }
  function ue(e, t, n, r, i) {
    let a = Math.max(1, Math.round((i - r) / S) + 1),
      o = Array.from({ length: 25 }, () => new Float64Array(a + 1)),
      s = Array.from({ length: 25 }, () => new Float64Array(a)),
      c = Array.from({ length: 25 }, () => new Float64Array(a)),
      l = le(e),
      u = 0,
      d = 0;
    for (let f of t) {
      let t = n.timeAt(f.beat),
        p = n.timeAt(f.endBeat) - t;
      f.nextBeat != null && (p = Math.min(p, n.timeAt(f.nextBeat) - t));
      let m = Math.min(0.04, 0.3 * p),
        h = p - Math.min(0.03, 0.15 * p);
      if (!(h - m >= e.hop)) continue;
      u++;
      let g = 0.5 / ((h - m) / e.hop + 1),
        _ = Math.max(0, Math.ceil((t + m + r - e.t0) / e.hop)),
        v = Math.min(e.n - 1, Math.floor((t + h + i - e.t0) / e.hop));
      for (let n = _; n <= v; n++) {
        let i = Math.round(e.midi[n] - f.midi);
        if (!(Math.abs(i) <= 12)) continue;
        let s = e.t0 + n * e.hop,
          c = Math.max(0, Math.ceil((s - t - h - r) / S - 1e-9)),
          l = Math.min(a - 1, Math.floor((s - t - m - r) / S + 1e-9));
        if (l >= c) {
          let e = o[i + 12];
          (e[c] += g), (e[l + 1] -= g);
        }
      }
      for (; d < l.length && l[d].t < t + r + w - T; ) d++;
      let y = [];
      for (let e = d; e < l.length && l[e].t <= t + i + w + T; e++) {
        let n = Math.round(l[e].semi - f.midi);
        if (!(Math.abs(n) <= 12)) continue;
        let i = l[e].t - t - w,
          o = Math.max(0, Math.ceil((i - T - r) / S)),
          s = Math.min(a - 1, Math.floor((i + T - r) / S)),
          u = c[n + 12];
        for (let e = o; e <= s; e++) {
          let t = 0.5 * (1 - Math.abs(r + e * S - i) / T);
          t > u[e] && (u[e] || y.push(n + 12, e), (u[e] = t));
        }
      }
      for (let e = 0; e < y.length; e += 2) {
        let t = y[e],
          n = y[e + 1];
        (s[t][n] += c[t][n]), (c[t][n] = 0);
      }
    }
    return {
      fits: o.map((e, t) => {
        let n = new Float64Array(a);
        for (let r = 0, i = 0; r < a; r++) (i += e[r]), (n[r] = i + s[t][r]);
        return n;
      }),
      count: u,
    };
  }
  function G(e) {
    let t = 0;
    for (let n = 1; n < e.length; n++) e[n] > e[t] && (t = n);
    return t;
  }
  function de(e, t, n, r, i) {
    let a = i === `take` ? r - x : Math.min(-0.1, r - x),
      { fits: o, count: s } = ue(
        e,
        t,
        n,
        a,
        i === `take` ? r + x : Math.max(0.8, r + x),
      ),
      c = o.map((e) => e[G(e)]),
      l = -1;
    for (let e = 0; e < o.length; e++)
      e !== 12 && (l < 0 || c[e] > c[l]) && (l = e);
    let u = c[l] > c[12] + Math.max(1, 0.1 * s) ? l - 12 : 0,
      d = o[u + 12],
      f = G(d),
      p = { at: r, best: a + f * S, key: u, fit: d[f], count: s, placed: !1 };
    if (!s || d[f] < Math.max(2, 0.25 * s)) return p;
    let m = d[f] - Math.max(0.5, 0.02 * s),
      h = f,
      g = f;
    for (; h > 0 && d[h - 1] >= m; ) h--;
    for (; g < d.length - 1 && d[g + 1] >= m; ) g++;
    let _ = (r - a) / S;
    return Math.max(h - _, _ - g, 0) * S <= 0.03
      ? { ...p, placed: !0 }
      : { ...p, at: a + ((h + g) / 2) * S, placed: !0 };
  }
  function K(e, n, r, i) {
    if (!r || !i.length) return r;
    let a = t(r.hz);
    if (i.some((e) => Math.abs(a - e.midi) <= b)) return r;
    let o = [];
    for (let t of i) {
      if (i.some((e) => e.repeat && Math.abs(e.midi - t.midi) < 0.5)) continue;
      let n = e.again(P(t.midi), b);
      n &&
        n.clarity >= Math.max(g, n.hz < r.hz ? r.clarity : 0.8 * r.clarity) &&
        o.push(n);
    }
    o.sort((e, t) => t.clarity - e.clarity);
    let s;
    for (let i of o) {
      if (i.hz > r.hz) return i;
      if (s === void 0) {
        let t = fe(n, e.fs / r.hz);
        s =
          t && q(t) >= 0.1 * q(n(0))
            ? e.find(t, Math.min(...o.map((e) => e.hz)) * 0.94, e.fs / 2.5)
            : null;
      }
      if (s && s.clarity >= 0.6 && Math.abs(t(s.hz) - t(i.hz)) <= 0.25)
        return i;
    }
    return r;
  }
  function q(e) {
    let t = 0;
    for (let n = 0; n < e.length; n++) t += e[n] * e[n];
    return t;
  }
  let J = (e, t, n) => (r) =>
    t - r >= 0 ? e.subarray(t - r, t - r + n) : null;
  function fe(e, t) {
    let n = Math.floor(t),
      r = t - n,
      i = e(0),
      a = e(n),
      o = e(n + 1);
    if (!i || !a || !o) return null;
    let s = new Float32Array(i.length);
    for (let e = 0; e < s.length; e++)
      s[e] = i[e] - ((1 - r) * a[e] + r * o[e]);
    return s;
  }
  function pe(n, r, i, a, o, c, l) {
    let { x: u, aRate: d, decim: m, hiMidi: h } = n,
      v = Math.max(1, Math.round(d * f)),
      y = Math.min(...a.map((e) => e.at)) - _ - 0.3,
      b = Math.max(...a.map((e) => Math.max(e.end, e.nextAt ?? 0))) + _ + 0.3,
      x = Math.max(p / 2, Math.floor((y - i) * d)),
      S = Math.min(u.length - p / 2, Math.ceil((b - i) * d)),
      C = Math.max(0, Math.floor((S - x) / v)),
      w = new Float64Array(C),
      T = new Float32Array(C),
      E = new Float32Array(C),
      D = new Float32Array(C),
      O = new Map();
    for (let n = 0; n < C; n++) {
      let a = x + n * v,
        f = i + (a * m) / r;
      w[n] = f;
      let p = o(f),
        _ = I(p, d),
        y = a - (_ >> 1),
        b = 0;
      for (let e = y; e < y + _; e++) b += u[e] * u[e];
      let S = e(Math.sqrt(b / _));
      if (((D[n] = S), (T[n] = NaN), S < l)) continue;
      let C = O.get(_);
      C || ((C = new s(_, d)), O.set(_, C));
      let k = J(u, y, _),
        A = K(C, k, C.find(k(0), P(p - 5 - 2), Math.min(d / 2.5, P(h))), c(f));
      A && ((E[n] = A.clarity), A.clarity >= g && (T[n] = t(A.hz)));
    }
    return {
      t: w,
      midi: T,
      clarity: E,
      db: D,
      n: C,
      hop: f,
      x: u,
      aRate: d,
      decim: m,
      t0: i,
      rate: r,
      hiMidi: h,
      near: new Map(),
      mpm: O,
    };
  }
  function me(e, t, n, r, i, a) {
    let { x: o, aRate: c } = e,
      l = I(r, c),
      u = t - (l >> 1);
    if (u + l > o.length) return null;
    let d = (e) => fe(J(o, u - e, l), n),
      f = d(0);
    if (!f) return null;
    let p = e.mpm.get(l);
    return (
      p || ((p = new s(l, c)), e.mpm.set(l, p)),
      K(p, d, p.find(f, P(r - 5 - 2), Math.min(c / 2.5, P(i))), a)
    );
  }
  function he(e, n, r, i) {
    let { t: a, midi: o, clarity: s, db: l, n: u } = e,
      d = 0;
    for (; d < u; ) {
      if (!Number.isNaN(o[d])) {
        d++;
        continue;
      }
      let f = d;
      for (; f < u && Number.isNaN(o[f]); ) f++;
      let p = [],
        m = [];
      for (let e = d - 1; e >= 0 && p.length < 4 && a[d] - a[e] <= 0.04; e--)
        Number.isNaN(o[e]) || p.push(o[e]);
      for (let e = f; e < u && m.length < 4 && a[e] - a[f - 1] <= 0.04; e++)
        Number.isNaN(o[e]) || m.push(o[e]);
      let h = p.length >= 2 ? c(p) : NaN,
        _ = m.length >= 2 ? c(m) - h : NaN;
      if (Math.abs(_) >= 0.5 && !y.some((e) => Math.abs(_ - e) < 0.5)) {
        let c = e.aRate / P(h);
        for (let u = d; u < f && a[u] - a[d] <= 0.15; u++) {
          if (l[u] < i) continue;
          let d = me(
            e,
            Math.round((a[u] - e.t0) * e.aRate),
            c,
            Math.min(n(a[u]), h),
            e.hiMidi,
            r(a[u]),
          );
          d &&
            d.clarity >= g &&
            Math.abs(t(d.hz) - h) >= 0.5 &&
            ((o[u] = t(d.hz)), (s[u] = d.clarity));
        }
      }
      d = f;
    }
  }
  function ge(e, n, r, i, a) {
    let o = e.aRate / P(a),
      s = [];
    for (let c = n; c <= r + 1e-9; c += f) {
      let n = me(
        e,
        Math.round((c - e.t0) * e.aRate),
        o,
        Math.min(i, a),
        i + 13,
        [{ midi: i }],
      );
      n && n.clarity >= g && s.push(t(n.hz));
    }
    return s.length >= 2 ? c(s) : null;
  }
  function _e(e, n, r, i, a) {
    let { x: o, aRate: l, decim: u, t0: d, rate: f } = e,
      p = P(n - 14),
      h = Math.ceil((2.5 * l) / p),
      _ = 96;
    for (; _ < h && _ < 4096; ) _ = Math.round(_ * 1.2);
    let v = e.mpm.get(_);
    v || ((v = new s(_, l)), e.mpm.set(_, v));
    let y = [],
      b = Math.max(1, Math.round((i - r) / m));
    for (let e = 0; e <= b; e++) {
      let s = r + ((i - r) * e) / b,
        c = Math.round(((s - d) * f) / u) - (_ >> 1);
      if (c < 0 || c + _ > o.length) continue;
      let m = J(o, c, _),
        h = K(v, m, v.find(m(0), p * 0.97, Math.min(l / 2.5, P(n + 13))), [
          { midi: n, repeat: a },
        ]);
      h && h.clarity >= g && y.push(t(h.hz));
    }
    return y.length >= 2 ? c(y) : null;
  }
  function ve(e, t, n) {
    if (e == null) return !0;
    if (n == null || Math.abs(n - t) < 0.5) return !1;
    let r = Math.min(n, t) - 0.6,
      i = Math.max(n, t) + 0.6;
    return e >= r && e <= i && Math.abs(e - t) > 0.6;
  }
  function ye(e, n, r, i) {
    let { x: a, aRate: o, decim: l, t0: u, rate: d } = e,
      f = P(n),
      p = Math.max(0.02, Math.min(0.045, i - r)),
      h = Math.max(
        Math.round(p * o),
        Math.ceil((3 * o) / (f * 2 ** (-1 / 12))),
      ),
      g = 96;
    for (; g < h && g < 4096; ) g = Math.round(g * 1.2);
    let _ = e.mpm.get(g);
    _ || ((_ = new s(g, o)), e.mpm.set(g, _));
    let v = [],
      y = 0,
      b = Math.max(1, Math.round((i - r) / m));
    for (let o = 0; o <= b; o++) {
      let s = b ? r + ((i - r) * o) / b : (r + i) / 2,
        c = Math.round(s / m),
        p = `${c}|${g}|${Math.round(n * 4)}`,
        h = e.near.get(p);
      if (h === void 0) {
        let t = Math.round(((c * m - u) * d) / l) - (g >> 1);
        (h =
          t >= 0 && t + g <= a.length ? _.near(a.subarray(t, t + g), f) : null),
          e.near.set(p, h);
      }
      y++, h && h.clarity >= 0.45 && v.push(t(h.hz));
    }
    return { share: y ? v.length / y : 0, midi: v.length ? c(v) : null };
  }
  function Y(e, t) {
    let { t: n, n: r } = e,
      i = 0,
      a = r;
    for (; i < a; ) {
      let e = (i + a) >> 1;
      n[e] < t ? (i = e + 1) : (a = e);
    }
    return i;
  }
  function X(e, t, n) {
    let r = [],
      { t: i, midi: a, n: o } = e;
    for (let s = Y(e, t); s < o && i[s] <= n; s++)
      Number.isNaN(a[s]) || r.push(a[s]);
    return r;
  }
  function be(e, t) {
    return t.map((n, r) => {
      let i = e[t[Math.max(0, r - 1)]],
        a = e[n],
        o = e[t[Math.min(t.length - 1, r + 1)]];
      return Math.max(Math.min(i, a), Math.min(Math.max(i, a), o));
    });
  }
  function xe(e, t, n, r) {
    let { t: i, midi: a } = e,
      o = [];
    for (let r = Y(e, t + 0.01); r < e.n && i[r] <= n; r++)
      Number.isNaN(a[r]) || o.push(r);
    if (o.length < 4) return n;
    let s = be(a, o);
    for (let e = 3; e < o.length - 1; e++) {
      let a = c(s.slice(Math.max(0, e - 4), e)),
        l = s[e] - a,
        u = s[e + 1] - a;
      if (
        Math.abs(l) >= N &&
        Math.abs(u) >= N &&
        Math.sign(l) === Math.sign(u) &&
        Math.abs(s[e] - r) > Math.abs(a - r)
      ) {
        let r = i[o[e - 1]];
        return r - t >= 0.02 ? r : n;
      }
    }
    return n;
  }
  function Se(e, t, n, r, i, a = []) {
    let o = [],
      { db: s, n: l, time: u } = e,
      d = Math.max(2, Math.round(0.06 / e.dt));
    for (let t = 2; t < l - 2; t++) {
      if (
        !(
          s[t] <= s[t - 1] &&
          s[t] <= s[t + 1] &&
          s[t] <= s[t - 2] &&
          s[t] < s[t + 2]
        )
      )
        continue;
      let n = t,
        i = s[t];
      for (let e = t + 1; e < Math.min(l, t + d); e++)
        s[e] > i && ((i = s[e]), (n = e));
      let a = i - s[t];
      if (a < 3 || i < r) continue;
      let c = Math.max(s[t] + a / 2, i - 15),
        f = t;
      for (; f < n && s[f + 1] < c; ) f++;
      let p = (c - s[f]) / (s[f + 1] - s[f] || 1);
      o.push({
        t: u(f) + Math.max(0, Math.min(1, p)) * e.dt,
        kind: `attack`,
        strength: a,
      });
    }
    {
      let { t, v: i, n: a } = n;
      for (let n = 1; n < a - 1; n++) {
        let d = !0;
        for (let e = 1; e <= 3 && d; e++)
          ((n - e >= 0 && i[n - e] > i[n]) ||
            (n + e < a && i[n + e] >= i[n])) &&
            (d = !1);
        if (!d) continue;
        let f = [];
        for (let e = Math.max(0, n - 20); e < Math.min(a, n + 20 + 1); e++)
          f.push(i[e]);
        let p = c(f);
        if (!(i[n] > p * 1.6 + 0.02)) continue;
        let m = W(e, t[n]),
          h = m;
        for (let t = m; t >= Math.max(0, m - Math.round(0.03 / e.dt)); t--)
          s[t] < s[h] && (h = t);
        let g = m;
        for (let t = m; t < Math.min(l, m + Math.round(0.03 / e.dt)); t++)
          s[t] > s[g] && (g = t);
        if (s[g] < r) continue;
        let _ = t[n] - O / 4;
        if (s[g] - s[h] >= 1.5) {
          let t = Math.max(s[h] + (s[g] - s[h]) / 2, s[g] - 15),
            n = h;
          for (; n < g && s[n + 1] < t; ) n++;
          _ =
            u(n) +
            Math.max(0, Math.min(1, (t - s[n]) / (s[n + 1] - s[n] || 1))) *
              e.dt;
        }
        o.push({ t: _, kind: `flux`, strength: i[n] / (p || 0.001) });
      }
    }
    let { t: p, midi: m } = t,
      h = [];
    for (let e = 0; e < t.n; e++) Number.isNaN(m[e]) || h.push(e);
    let g = be(m, h),
      _ = 1;
    for (; _ < h.length; ) {
      let e = p[h[_]] - p[h[_ - 1]];
      if (e > 4.5 * f) {
        let t = c(g.slice(Math.max(0, _ - 4), _)),
          n = c(g.slice(_, _ + 4));
        e <= 0.08 &&
          Math.abs(n - t) >= D &&
          o.push({
            t: p[h[_ - 1]] + f,
            kind: `slur`,
            strength: Math.abs(n - t),
          }),
          _++;
        continue;
      }
      let t = c(g.slice(Math.max(0, _ - 4), _));
      if (Math.abs(g[_] - t) < 0.15) {
        _++;
        continue;
      }
      let n = Math.sign(g[_] - t),
        r = _,
        i = g[_];
      for (
        ;
        r + 1 < h.length &&
        p[h[r + 1]] - p[h[r]] <= 4.5 * f &&
        p[h[r + 1]] - p[h[_]] <= 0.15 &&
        (g[r + 1] - i) * n >= -0.08;

      )
        if ((r++, (g[r] - i) * n > 0 && (i = g[r]), Math.abs(i - t) >= D)) {
          let e = r;
          for (; e - 1 > _ && p[h[r]] - p[h[e - 1]] <= 0.015000000999999999; )
            e--;
          if (p[h[r]] - p[h[e]] >= 0.6 * 0.015 && Math.abs(g[r] - g[e]) < 0.2) {
            r = e;
            break;
          }
        }
      let a = Math.abs(i - t);
      a >= D
        ? (o.push({ t: p[h[_ - 1]], kind: `slur`, strength: a }), (_ = r + 1))
        : _++;
    }
    o.sort((e, t) => e.t - t.t);
    for (let t of o)
      (t.top = Z(e, t.t, t.t + 0.008)),
        (t.peak = Z(e, t.t, t.t + 0.04)),
        (t.quiet = t.peak < i - 24),
        (t.rise = t.peak - Q(e, t.t - 0.03, t.t)),
        (t.hold = Q(e, t.t + 0.012, t.t + 0.025)),
        (t.before = Z(e, t.t - 0.15, t.t)),
        (t.ending = s[W(e, t.t)] - Z(e, t.t + 0.005, t.t + 0.02) > 6),
        t.kind === `slur` && (t.slur = !0);
    let v = o.filter(
        (t) =>
          t.slur ||
          (t.kind === `attack` &&
            t.rise >= 6 &&
            t.top - t.hold <= 4 &&
            Z(e, t.t, t.t + 0.08) - t.hold <= 20) ||
          !a.some((e) => t.t >= e - 0.006 && t.t <= e + 0.008),
      ),
      y = [],
      b = { attack: 3, flux: 2, slur: 1, voice: 0 };
    for (let e of v) {
      let t = y[y.length - 1];
      if (t && e.t - t.t < 0.012) {
        let n = t.slur || e.slur;
        (b[e.kind] > b[t.kind] ||
          (e.kind === t.kind && e.strength > t.strength)) &&
          (y[y.length - 1] = e),
          (y[y.length - 1].slur = n);
        continue;
      }
      y.push(e);
    }
    return y;
  }
  function Z(e, t, n) {
    let r = -1 / 0;
    for (let i = W(e, t), a = W(e, n); i <= a; i++) r = Math.max(r, e.db[i]);
    return r;
  }
  function Q(e, t, n) {
    let r = 1 / 0;
    for (let i = W(e, t), a = W(e, n); i <= a; i++) r = Math.min(r, e.db[i]);
    return r;
  }
  function Ce(e, t, n, r, i, a = null) {
    if (t.quiet) return a && (a.r = `quiet`), -1 / 0;
    if (t.ending && !t.slur) return a && (a.r = `ending`), -1 / 0;
    let o = r != null && Math.abs(r - e.midi) < 0.5;
    if (
      o &&
      !t.slur &&
      ((t.rise < 1 && !(t.kind === `flux` && t.strength >= 2.2)) ||
        t.peak < t.before - 6)
    )
      return (
        a &&
          (a.r = `no attack (rise ${t.rise.toFixed(1)}, ${(t.peak - t.before).toFixed(1)} dB on the note before)`),
        -1 / 0
      );
    let s = t.t - e.at,
      l = s < 0 ? e.gapPrev : e.gapNext,
      u = Math.min(0.3, Number.isFinite(l) ? l / 2 : 0.3),
      d = Math.abs(s);
    if (d > A || d > 1.9 * u) return a && (a.r = `far`), -1 / 0;
    let f = s < 0 ? r : i;
    if (d > u && f != null && Math.abs(f - e.midi) < 0.5)
      return a && (a.r = `same-pitch neighbour`), -1 / 0;
    let p = d <= u ? 2 * (d / u) ** 2 : 2 + 6 * ((d - u) / u) ** 2,
      m = Math.max(
        0.04,
        Math.min(0.3, 0.7 * Math.min(e.end - e.at, e.gapNext)),
      ),
      g = Math.min(0.025, 0.3 * m),
      _ =
        t.t + Math.min(m, Math.max(g + 0.02, (e.nextAt ?? 1 / 0) - 0.01 - t.t)),
      v = X(n, t.t + g, _),
      y = v.length >= 2 ? c(v) : null,
      b;
    if (y != null && Math.abs(y - e.midi) <= 0.6)
      b = 3 + 0.5 * (1 - Math.abs(y - e.midi) / 0.6);
    else {
      let a = ve(y, e.midi, r) ? ye(n, e.midi, t.t + g, _) : null,
        s =
          !(a && a.share >= h) && y == null && !t.slur && t.rise >= 6
            ? _e(n, e.midi, t.t + g, _, o)
            : null;
      b =
        a && a.share >= h
          ? 3
          : s == null
            ? y == null
              ? -3
              : d > u &&
                  ((r != null && r !== e.midi && Math.abs(y - r) <= 0.5) ||
                    (i != null && i !== e.midi && Math.abs(y - i) <= 0.5))
                ? -2
                : r != null &&
                    Math.abs(y - r) <= 0.5 &&
                    (t.rise < 3 || t.peak < t.before - 6) &&
                    (!t.slur || we(n, t, y))
                  ? -3
                  : k
            : Math.abs(s - e.midi) <= 0.6
              ? 3
              : k;
    }
    let x =
      t.kind === `attack`
        ? 0.6 * Math.min(1, t.strength / 15)
        : t.kind === `flux`
          ? 0.3 *
            Math.min(1, (t.strength - 1) / 3) *
            Math.min(1, Math.max(0, t.rise) / 3)
          : t.kind === `slur`
            ? 0.3 * Math.min(1, t.strength / 2)
            : 0;
    return (
      a &&
        Object.assign(a, {
          pitch: +b.toFixed(2),
          pm: y == null ? null : +y.toFixed(2),
          time: +p.toFixed(2),
          bonus: +x.toFixed(2),
          rise: +t.rise.toFixed(1),
        }),
      b - p + x
    );
  }
  function we(e, t, n) {
    let r = X(e, t.t - 0.04, t.t - 0.005);
    return r.length >= 2 && Math.abs(c(r) - n) <= 0.5;
  }
  var Te = class {
    constructor(e) {
      (this.n = e),
        (this.v = new Float64Array(e + 1).fill(-1 / 0)),
        (this.id = new Int32Array(e + 1).fill(-1));
    }
    put(e, t, n) {
      for (let r = e + 1; r <= this.n; r += r & -r)
        t > this.v[r] && ((this.v[r] = t), (this.id[r] = n));
    }
    before(e) {
      let t = -1 / 0,
        n = -1;
      for (let r = e; r > 0; r -= r & -r)
        this.v[r] > t && ((t = this.v[r]), (n = this.id[r]));
      return [t, n];
    }
  };
  let $ = null;
  function Ee(e, t, n) {
    let r = e.length,
      i = t.length,
      a = new Int32Array(r).fill(-1);
    if (!i) return a;
    let o = new Te(i),
      s = [],
      c = [],
      l = [],
      u = [],
      d = 0;
    for (let a = 0; a < r; a++) {
      let f = e[a],
        p = a > 0 ? e[a - 1].midi : f.g.prevMidi,
        m = a + 1 < r ? e[a + 1].midi : f.g.nextMidi;
      for (; d < i && t[d].t < f.at - A; ) d++;
      let h = [];
      for (let e = d; e < i && t[e].t <= f.at + A; e++) {
        let r = $
            ? {
                j: a,
                k: e,
                dt: Math.round((t[e].t - f.at) * 1e3),
                kind: t[e].kind,
              }
            : null,
          i = Ce(f, t[e], n, p, m, r);
        if ((r && ((r.s = i), $.push(r)), !(i > 0))) continue;
        let [s, c] = o.before(e),
          l = s > 0 ? s : 0;
        h.push([e, i + l, s > 0 ? c : -1]);
      }
      for (let [e, t, n] of h) {
        let r = s.length;
        s.push(a), c.push(e), l.push(t), u.push(n), o.put(e, t, r);
      }
    }
    let f = -1;
    for (let e = 0; e < l.length; e++) (f < 0 || l[e] > l[f]) && (f = e);
    for (let e = f; e >= 0; e = u[e]) a[s[e]] = c[e];
    return a;
  }
  function De(e, t) {
    let n = (e) => (M / e) ** 0.75 - 1,
      r = t < M ? (20 * n(t)) / n(0.1) : 0;
    return {
      inTune: Math.max(e, Math.min(45, e + r)),
      wrong: Math.min(60, 50 + r / 2),
    };
  }
  function Oe(e, t, n, r, i, a) {
    let o = e.length,
      s = new Float64Array(o).fill(1 / 0),
      l = 1 / 0;
    for (let e = o - 1; e >= 0; e--) (s[e] = l), t[e] >= 0 && (l = n[t[e]].t);
    let u = new Set(Array.from(t).filter((e) => e >= 0)),
      d = new Float64Array(o).fill(NaN),
      f = -1 / 0,
      p = null;
    return {
      verdicts: e.map((l, m) => {
        let g = t[m];
        if (g < 0) return (p = null), te(l);
        let _ = m > 0 ? e[m - 1].midi : l.g.prevMidi,
          b = n[g].t,
          x = Math.min(s[m] - 0.01, b + (l.end - l.at) + 0.1, b + 1);
        m + 1 < o &&
          t[m + 1] < 0 &&
          (x = Math.min(x, Math.max(e[m + 1].at, b + 0.03)));
        let S = ke(i, f, b),
          C = S ? [_, p] : [],
          w = (e, t) => {
            let n = X(r, e, t);
            if (n.length < 2) return !1;
            let i = c(n);
            if (Math.abs(i - l.midi) <= 0.6) return !1;
            for (let e of C)
              if (
                e != null &&
                (Math.abs(i - e) <= 0.6 || (i - e) * (i - l.midi) < 0)
              )
                return !1;
            return !0;
          },
          T = (e) => {
            let t = X(r, e + 0.01, Math.min(x, e + 0.08));
            return t.length >= 2 && Math.abs(c(t) - l.midi) <= 0.6;
          },
          E = b,
          D = !1;
        for (
          let e = g + 1;
          e < n.length && n[e].t - b <= ee && n[e].t < x && !u.has(e);
          e++
        )
          if (
            n[e].t - b >= 0.015 &&
            w(b + 0.005, n[e].t - 0.005) &&
            T(n[e].t)
          ) {
            (E = n[e].t), (D = !0);
            break;
          }
        if (!D)
          for (
            let e = g - 1;
            e >= 0 && b - n[e].t <= ee && !(u.has(e) || n[e].t <= f + 0.03);
            e--
          ) {
            w(n[e].t, b - 0.005) &&
              Math.abs(n[e].t - l.at) < Math.abs(b - l.at) &&
              ((b = n[e].t), (D = !0));
            break;
          }
        let O = x;
        {
          let e = Z(i, E, E + 0.06),
            t = W(i, O),
            n = W(i, E);
          for (; n < t && i.db[n] < e - 6; ) n++;
          let r = -1;
          for (let a = Math.max(n, W(i, E + 0.025)); a <= t; a++) {
            if (i.db[a] >= e - 12) continue;
            let n = a;
            for (; n <= t && i.db[n] < e - 6; ) n++;
            if (n > t) {
              r = a;
              break;
            }
            a = n;
          }
          if (r > n) {
            let e = c(
                Array.from(i.db.subarray(n, Math.max(n + 1, (n + r + 1) >> 1))),
              ),
              t = r,
              a = i.db[r];
            for (
              let o = r - 1;
              o > n && ((a = Math.max(a, i.db[o])), !(a >= e - 2));
              o--
            )
              i.db[o] < e - 4 && (t = o);
            O = Math.max(E + 0.02, i.time(t - 1));
          }
        }
        O - E < v && (O = xe(r, E, O, l.midi));
        let k = Math.max(0.02, O - E),
          A = Math.max(0.01, Math.min(0.15, k * 0.6)),
          j = O - Math.min(0.02, k / 8),
          M = null;
        if (k < v && S) {
          let e = X(r, b - 0.04, b - 0.002),
            t = p ?? (e.length >= 2 ? c(e) : _),
            n = t == null ? 0 : l.midi - t;
          Math.abs(n) >= 0.5 &&
            !y.some((e) => Math.abs(n - e) < 0.5) &&
            (M = ge(r, E + A, j, l.midi, t));
        }
        if (M == null) {
          let e = X(r, E + A, j);
          if (
            (e.length < 2 && (e = X(r, E + Math.min(0.01, k / 4), O)),
            (M = e.length >= 2 ? c(e) : null),
            ve(M, l.midi, S ? _ : null))
          ) {
            let e = ye(r, l.midi, E + Math.min(0.01, k / 4), j);
            e.share >= h && (M = e.midi);
          }
          (M ??= _e(
            r,
            l.midi,
            E + Math.min(0.01, k / 4),
            j,
            _ != null && Math.abs(_ - l.midi) < 0.5,
          )),
            (M ??= e.length ? c(e) : l.midi);
        }
        p = M;
        let N = (M - l.midi) * 100;
        f = b;
        let P = b - l.at;
        d[m] = P;
        let F = V(l, P),
          I = De(a, k),
          L =
            Math.abs(N) > I.wrong
              ? `wrong`
              : Math.abs(N) <= I.inTune
                ? `in`
                : N > 0
                  ? `sharp`
                  : `flat`,
          R = E;
        for (let e of Ae(r, E, O)) R = e;
        return {
          i: l.g.i,
          timing: F,
          pitch: L,
          onsetMs: Math.round(P * 1e3),
          cents: Math.round(N),
          playedMidi: M,
          chipped: D,
          held: Math.max(
            0,
            Math.min(1.5, (R - b) / Math.max(0.05, l.end - l.at)),
          ),
        };
      }),
      deltas: d,
    };
  }
  function ke(e, t, n) {
    return (
      Q(e, Math.max(t + 0.02, n - 0.25), n - 0.005) > Z(e, n, n + 0.06) - 25
    );
  }
  function* Ae(e, t, n) {
    let { t: r, midi: i, n: a } = e;
    for (let o = Y(e, t); o < a && r[o] <= n; o++)
      Number.isNaN(i[o]) || (yield r[o]);
  }
  self.onmessage = (e) => {
    let { id: t, job: n } = e.data || {};
    try {
      let { verdicts: e, latency: r } = L({ ...n, clock: d.from(n.clock) });
      self.postMessage({ id: t, verdicts: e, latency: r });
    } catch (e) {
      self.postMessage({ id: t, error: String(e?.message || e) });
    }
  };
})();
