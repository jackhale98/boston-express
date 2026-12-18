"""Stand Clear soundtrack, played on real recorded instruments (VSCO 2 CE and VCSL, both CC0).

Three versions of the same two-step, the same length and sample-aligned, so the game can crossfade between them by
screen without restarting the music:
  office  - the full two-step (Office)
  line    - folk harp, bass, violin and flute, half-time and spacious (Board / "Open Line")
  ledger  - quiet upright piano alone (Almanac and Timetable / "Ledger")
The notes of the office version come straight from compose.py, which holds the tune and chords.
"""
import os, re, random, sys
import numpy as np, soundfile as sf
import pyloudnorm as pyln
from scipy.signal import fftconvolve, butter, sosfilt
import compose as C

SR = 44100
S = '/home/claude/samples'
L = int(round(C.LOOP_SEC * SR))          # loop length in samples (124.8 s)
TAIL = 6 * SR
rng = random.Random(1903)

# ---------------------------------------------------------------- the sampler
NOTE = {'C': 0, 'D': 2, 'E': 4, 'F': 5, 'G': 7, 'A': 9, 'B': 11}

def midi(tok):
    return NOTE[tok[0]] + ('#' in tok) + 12 * (int(tok[-1]) + 1)

_cache = {}
def load(path):
    if path not in _cache:
        x, sr = sf.read(path, dtype='float32', always_2d=True)
        assert sr == SR
        if x.shape[1] == 1: x = np.repeat(x, 2, 1)
        x = x[:, :2]
        on = int(np.argmax(np.abs(x).max(1) > 10 ** (-48 / 20)))   # trim the silent lead-in so notes land on time
        x = x[max(0, on - int(0.004 * SR)):]
        x[:int(0.004 * SR)] *= np.linspace(0, 1, int(0.004 * SR))[:, None]
        _cache[path] = x
    return _cache[path]

_att = {}
def attack(path):
    """Seconds from the start of a (trimmed) sample until it reaches half its early peak level."""
    if path not in _att:
        e = np.abs(load(path)).max(1)[:SR]; w = int(0.01 * SR)
        env = np.convolve(e, np.ones(w) / w, 'same')
        _att[path] = np.argmax(env > 0.5 * env.max()) / SR
    return _att[path]

class Inst:
    """regions: {layer: [(key, [paths...]), ...]}. mode 'sustain' holds until note-off; 'damped' stops at note-off
    (piano dampers); 'ring' lets the string ring on for `ring` seconds after note-off."""
    def __init__(self, regions, mode, release=0.25, ring=0.0, gain=1.0, lead=0.0, even=False):
        self.reg, self.mode, self.rel, self.ring, self.gain = regions, mode, release, ring, gain
        self.even = even   # bring every note's attack to the same loudness, so no sample jumps out of the line
        self.lead = lead   # most of a slow attack is played ahead of the beat, as a sampler's negative delay would
        self.layers = sorted(regions)
        self.rr = 0

    def note(self, key, vel, dur):
        layer = self.layers[min(len(self.layers) - 1, int(vel / 128 * len(self.layers)))]
        skey, paths = min(self.reg[layer], key=lambda r: (abs(r[0] - key), r[0] < key))
        self.rr += 1
        x = load(paths[self.rr % len(paths)])
        ratio = 2 ** ((key - skey) / 12)
        hold = dur + (self.ring if self.mode == 'ring' else 0)
        n = min(int((hold + self.rel) * SR), int((len(x) - 2) / ratio))
        pos = np.arange(n) * ratio
        y = np.stack([np.interp(pos, np.arange(len(x)), x[:, c]) for c in range(2)], 1)
        h = int(hold * SR)
        if h < n:   # release: an exponential fade after the note ends
            y[h:] *= np.exp(-np.arange(n - h) / (self.rel / 5 * SR))[:, None]
        y[-64:] *= np.linspace(1, 0, min(64, len(y)))[:, None]
        pre = min(attack(paths[self.rr % len(paths)]) * 0.7, self.lead) / ratio if self.lead else 0.0
        if self.even:
            early = y[:int(0.15 * SR)]
            y = y * (0.12 / max(1e-4, float(np.sqrt((early ** 2).mean()))))
        return y * self.gain * (vel / 100) ** 1.4, pre

def files(d):
    out = []
    for r, _, fs in os.walk(os.path.join(S, d)):
        out += [os.path.join(r, f) for f in fs if f.lower().endswith('.wav')]
    return sorted(out)

def by_name(d, layer_re, octave_fix):
    """Group samples by layer and key from file names like XX_A#3_v2_rr1.wav. octave_fix: these libraries name
    notes an octave below their sounding pitch (checked by pitch analysis)."""
    reg = {}
    for p in files(d):
        b = os.path.basename(p)
        k = midi(re.findall(r'_([A-G]#?\d)_', b)[0]) + octave_fix
        lay = re.findall(layer_re, b)[0]
        reg.setdefault(lay, {}).setdefault(k, []).append(p)
    return {l: sorted(v.items()) for l, v in reg.items()}

def piano_regions():
    d = 'VSCO-2-CE/Keys/Upright Piano'
    reg = {}
    for p in files(d):
        m = re.match(r'Player_dyn(\d)_rr1_(\d+)\.wav', os.path.basename(p))
        reg.setdefault(int(m[1]), {}).setdefault(21 + 2 * int(m[2]), []).append(p)
    return {l: sorted(v.items()) for l, v in reg.items()}

def perc(d, pattern):
    return {0: [(60, [p for p in files(d) if re.search(pattern, os.path.basename(p))])]}

INST = {
    'piano':  Inst(piano_regions(), 'damped', release=0.35, gain=1.0),
    # The violin's layers are named p and f; layers are picked in sorted order, soft first, so p must sort before f.
    # (Sorted as letters, f came first: soft answers played the loud samples and the loud lead the soft ones.)
    'violin': Inst({{'p': '1', 'f': '2'}[k]: v for k, v in by_name('VSCO-2-CE/Strings/Solo Violin/Arco Vib', r'_([pf])\.wav', 0).items()}, 'sustain', 0.35, gain=1.0, lead=0.15),
    'clar':   Inst(by_name('VSCO-2-CE/Woodwinds/Clarinet/susLong', r'_v(\d)_', 12), 'sustain', 0.25, lead=0.15),
    'flute':  Inst(by_name('VSCO-2-CE/Woodwinds/Flute/susvib', r'_v(\d)_', 12), 'sustain', 0.3, lead=0.15),
    # One loudness layer only: the louder layer covers just the lowest notes, so higher ones were stretched far from
    # their sample and some plucks jumped out. Each pluck is evened to the same attack level as well.
    'cbass':  Inst({k: v for k, v in by_name('VSCO-2-CE/Strings/Solo Contrabass/Pizz', r'_v(\d)_', 12).items() if k == '1'}, 'ring', 0.4, ring=0.3, even=True),
    'vlnens': Inst(by_name('VSCO-2-CE/Strings/Violin Section/susVib', r'_v(\d)', 12), 'sustain', 0.6, lead=0.3),
    'horn':   Inst(by_name('VSCO-2-CE/Brass/F Horn/sus', r'_v(\d)_', 12), 'sustain', 0.5, lead=0.1),
    'harp':   Inst(by_name('VCSL/Chordophones/Composite Chordophones/Folk Harp', r'_v(\d)_', 12), 'ring', 0.8, ring=1.2),
    'shk_dn': Inst(perc('VCSL/Idiophones/Struck Idiophones/Shaker, Small', r'LowFaster_Down'), 'ring', 0.05),
    'shk_up': Inst(perc('VCSL/Idiophones/Struck Idiophones/Shaker, Small', r'LowFaster_Up'), 'ring', 0.05),
    'snare':  Inst(perc('VCSL/Membranophones/Struck Membranophones/Snare Drum, Rope Tension', r'hi_sn_Main_vl1'), 'ring', 0.3, ring=0.4),
}

# ---------------------------------------------------------------- arrangements -> [(beat, beats, key, vel, inst, jitter)]
def jit(s=0.010):
    return rng.uniform(-s, s)

def office():
    ev = []
    m = {C.PIANO: 'piano', C.PMEL: 'piano', C.BASS: 'cbass', C.CLAR: 'clar', C.VIOL: 'violin', C.STR: 'vlnens', C.HORN: 'horn'}
    for b, d, k, v, ch, j in C.ev:
        if ch == C.DRUM:
            if k == 38:   # the chuff: shaker pushed forward on the beat, pulled back on the off-beat
                ev.append((b, d, 60, v + 30, 'shk_dn' if (b % 1) < 0.25 else 'shk_up', j))
            elif k == 40:
                ev.append((b, d, 60, v + 6, 'snare', j))
            else:
                ev.append((b, d, 60, v + 20, 'shk_up', j))
        else:
            ev.append((b, d, k, v, m[ch], j))
    return ev

# the "Open Line" countermelody: long notes over the A-strain chords, echoing the hook's C-A-C-F shape
LINE_MEL = [
    'C5:1.5 F5:2.5', 'F#5:2 D5:2', 'D5:2 G5:2', 'G5:3 r:1',
    'A5:1.5 F5:2.5', 'E5:2 C#5:2', 'D5:2 F5:2', 'D5:2 Bb4:2',
    'C5:1.5 F5:2.5', 'Eb5:4', 'D5:2 F5:2', 'Db5:4',
    'C5:2 F5:2', 'F#5:2 A5:2', 'G5:2 E5:2', 'F5:4',
]

def chord_parts(bar):
    out = []
    halves = C.chords[bar].split('|')
    for h, name in enumerate(halves):
        root, fifth, tones = C.CH[name]
        out.append((bar * 4 + h * 4 / len(halves), 4 / len(halves), C.n(root), [C.n(t) for t in tones]))
    return out

def line():
    ev = []
    for bar in range(C.BARS):
        trio = C.SEC_B <= bar < C.SEC_A2
        for start, span, root, tones in chord_parts(bar):
            up = [root, root + 7] + tones + [tones[0] + 12]
            seq = [0, 1, 2, 3, 4, 5, 4, 3] if span == 4 else [0, 2, 3, 4]
            for i, idx in enumerate(seq):
                b = start + i * 0.5
                ev.append((b, start + span - b, up[idx], (60 if i == 0 else 48 + 4 * (i % 2 == 0)) - (6 if trio else 0), 'harp', jit()))
            ev.append((start, span * 0.9, root - 12, 74, 'cbass', jit()))   # half-time bass: once per chord
        if not trio and bar >= C.SEC_A:   # a light, distant chuff while the trains are moving
            for k in range(8):
                ev.append((bar * 4 + k * 0.5, 0.4, 60, 46 if k % 2 == 0 else 34, 'shk_dn' if k % 2 == 0 else 'shk_up', jit(0.006)))
    for b, d, k in C.parse(LINE_MEL, C.SEC_A):
        ev.append((b, d, k, 66, 'violin', jit()))
    for b, d, k in C.parse(C.B_MEL, C.SEC_B):
        ev.append((b, d, k, 70, 'flute', jit()))
    for b, d, k in C.parse(LINE_MEL, C.SEC_A2):     # last strain: flute takes the line, violin an octave below
        ev.append((b, d, k, 66, 'flute', jit()))
        ev.append((b, d, k - 12, 58, 'violin', jit()))
    return ev

def ledger():
    ev = []
    for bar in range(C.BARS):
        for start, span, root, tones in chord_parts(bar):
            ev.append((start, span, root, 50, 'piano', jit()))
            roll = [tones[0], tones[1], tones[2], tones[1], tones[0], tones[1]] if span == 4 else [tones[0], tones[1], tones[2]]
            for i, k in enumerate(roll):   # a quiet broken chord, held as if on the pedal
                b = start + 1 + i * 0.5 if span == 4 else start + 0.5 + i * 0.5
                ev.append((b, start + span - b, k, 36 + (4 if i == 0 else 0), 'piano', jit()))
    for b, d, k in C.parse(['r:2 A4:.5 C5:.5 F5:1', 'E5:.5 F5:.5 A5:1 r:2',
                            'r:2 G4:.5 Bb4:.5 E5:1', 'D5:.5 E5:.5 G5:.5 Bb5:.5 G5:1 E5:1'], 0):
        ev.append((b, d * 0.9, k, 50, 'piano', jit()))
    for melody, start, vel in [(C.A_MEL, C.SEC_A, 60), (C.B_MEL, C.SEC_B, 56), (C.A2_MEL, C.SEC_A2, 52)]:
        for b, d, k in C.parse(melody, start):
            ev.append((b, d * 0.95, k, vel, 'piano', jit()))
    return ev

# ---------------------------------------------------------------- mixing
def render_stem(ev, inst):
    buf = np.zeros((L + TAIL, 2), np.float32)
    for b, d, k, v, name, j in ev:
        if name != inst: continue
        t0 = (C.sec(b) + j) % C.LOOP_SEC
        y, pre = INST[name].note(k, int(np.clip(v + rng.randint(-4, 4), 1, 127)), C.sec(b + d) - C.sec(b))
        i = int(((t0 - pre) % C.LOOP_SEC) * SR)
        buf[i:i + len(y)] += y[:len(buf) - i]
    out = buf[:L].copy(); out[:TAIL] += buf[L:]   # wrap the tail round to the start: a seamless loop
    return out

def peaking(x, f0, db, q):
    A = 10 ** (db / 40); w0 = 2 * np.pi * f0 / SR; al = np.sin(w0) / (2 * q)
    b = np.array([1 + al * A, -2 * np.cos(w0), 1 - al * A]); a = np.array([1 + al / A, -2 * np.cos(w0), 1 - al / A])
    return sosfilt(np.array([[*(b / a[0]), 1, a[1] / a[0], a[2] / a[0]]]), x, axis=0)

def circ_conv(x, ir):
    y = np.stack([fftconvolve(x[:, c], ir[:, c]) for c in range(2)], 1)
    out = y[:L].copy()
    tail = y[L:]
    for i in range(0, len(tail), L):
        out[:min(L, len(tail) - i)] += tail[i:i + L]
    return out

def active_db(x):
    """Level while the part is actually playing: RMS over 100 ms frames within 30 dB of its loudest frame."""
    f = int(0.1 * SR); r = np.sqrt((x[:len(x) // f * f] ** 2).mean(1).reshape(-1, f).mean(1) + 1e-15)
    db = 20 * np.log10(r); return 20 * np.log10(np.sqrt(np.mean(r[db > db.max() - 30] ** 2)))

def limit(x, thr=0.8):
    from scipy.ndimage import minimum_filter1d, uniform_filter1d
    g = np.minimum(1, thr / (np.abs(x).max(1) + 1e-9))
    g = uniform_filter1d(minimum_filter1d(g, int(0.012 * SR), mode='wrap'), int(0.006 * SR), mode='wrap')
    return x * g[:, None]

def section_env(bounds, gains):
    """A gain curve, one level per section, ramping over one beat across each boundary (and round the loop)."""
    t = np.arange(L) / SR
    env = np.zeros(L)
    centers = [C.sec(b * 4) for b in bounds[:-1]]
    ramp = C.BEAT
    g = np.array(gains)
    env[:] = g[0]
    for i, c in enumerate(centers):
        prev = g[i - 1]
        x = np.clip((t - (c - ramp / 2)) / ramp, 0, 1) if i else np.clip(((t + C.LOOP_SEC / 2) % C.LOOP_SEC - C.LOOP_SEC / 2 + ramp / 2) / ramp, 0, 1)
        seg = (t >= c - ramp / 2) & (t < (centers[i + 1] - ramp / 2 if i + 1 < len(centers) else C.LOOP_SEC - ramp / 2)) if i else (t < centers[1] - ramp / 2) | (t >= C.LOOP_SEC - ramp / 2)
        env[seg] = prev + (g[i] - prev) * x[seg]
    return env[:, None]

def mix(version, ev, table, target_lufs):
    dry = np.zeros((L, 2)); send = np.zeros((L, 2))
    stems = {}
    for inst, (rel, pan, rv, eq) in table.items():
        x = render_stem(ev, inst).astype(np.float64)
        for f0, db, q in eq:
            x = peaking(x, f0, db, q)
        stems[inst] = x
    ref = active_db(stems[next(iter(table))])
    for inst, (rel, pan, rv, eq) in table.items():
        x = stems[inst]; g = 10 ** ((ref + rel - active_db(x)) / 20)
        mono = x.mean(1, keepdims=True)
        Lg = np.cos((pan + 1) * np.pi / 4) * np.sqrt(2); Rg = np.sin((pan + 1) * np.pi / 4) * np.sqrt(2)
        x = np.hstack([x[:, :1] * 0.5 + mono * 0.5 * Lg, x[:, 1:] * 0.5 + mono * 0.5 * Rg])
        dry += x * g * (1 - rv * 0.5); send += x * g * rv
        print(f'  {version}/{inst}: {rel:+.0f} dB vs {next(iter(table))} (gain {20 * np.log10(g):+.1f} dB)')
    # ride each section to the same loudness (the trio a touch softer), with a one-beat ramp between sections
    ir = C.reverb_ir(); meter0 = pyln.Meter(SR)
    bounds = [0, C.SEC_A, C.SEC_B, C.SEC_A2, C.BARS]; offs = [0, 0, -0.5, 0]
    gains = np.ones(4)
    for _ in range(3):
        env = section_env(bounds, gains)
        out = dry * env + circ_conv(send * env, ir) * 0.9
        lv = [meter0.integrated_loudness(out[int(C.sec(a * 4) * SR):int(C.sec(b * 4) * SR)]) for a, b in zip(bounds, bounds[1:])]
        ref = np.mean(lv)
        gains *= 10 ** ((ref + np.array(offs) - np.array(lv)) / 20)
    print(f'  {version} section rides (dB):', np.round(20 * np.log10(gains / gains.max()), 1))
    env = section_env(bounds, gains)
    out = dry * env + circ_conv(send * env, ir) * 0.9
    out = sosfilt(butter(2, 40, 'high', fs=SR, output='sos'), np.vstack([out[-SR:], out]), axis=0)[SR:]   # warm-started, so the loop stays seamless
    meter = pyln.Meter(SR)
    for _ in range(3):   # loudness to target, with the limiter catching only the odd peak
        out *= 10 ** ((target_lufs - meter.integrated_loudness(limit(out))) / 20)
    out = limit(out)
    sf.write(f'/home/claude/out/real/stand-clear-{version}.wav', out.astype(np.float32), SR, subtype='PCM_16')
    print(version, 'lufs', round(meter.integrated_loudness(out), 1), 'peak', round(float(np.abs(out).max()), 3))
    return out

LOW_MID = [(350, -2.0, 1.0)]
PRESENCE = [(3000, 1.5, 0.8)]
#             level vs first part (dB, while playing)  pan   reverb  eq
TABLES = {
    'office': {'piano': (0, -0.10, 0.22, LOW_MID), 'cbass': (-8, 0.0, 0.10, []), 'clar': (+1, 0.25, 0.30, PRESENCE),
               'violin': (+1, -0.25, 0.32, PRESENCE), 'vlnens': (-9, 0.10, 0.45, LOW_MID), 'horn': (-11, -0.15, 0.45, LOW_MID),
               'shk_dn': (-15, 0.20, 0.15, []), 'shk_up': (-18, 0.20, 0.15, []), 'snare': (-20, 0.10, 0.25, [])},
    'line':   {'harp': (0, 0.10, 0.35, LOW_MID), 'cbass': (-8, 0.0, 0.15, []), 'violin': (+2, -0.25, 0.38, PRESENCE),
               'flute': (+1, 0.25, 0.40, []), 'shk_dn': (-18, 0.30, 0.25, []), 'shk_up': (-21, 0.30, 0.25, [])},
    'ledger': {'piano': (0, 0.0, 0.30, LOW_MID)},
}
TARGET = {'office': -16.5, 'line': -17.0, 'ledger': -18.0}

if __name__ == '__main__':
    os.makedirs('/home/claude/out/real', exist_ok=True)
    which = sys.argv[1:] or list(TABLES)
    for v in which:
        mix(v, {'office': office, 'line': line, 'ledger': ledger}[v](), TABLES[v], TARGET[v])
