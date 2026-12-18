"""Stand Clear — "The Express Office Two-Step": an original 1890s-style parlor two-step, rendered as a seamless loop.

Form: Intro (4) | A (16, piano melody) | B (16, trio in Bb, clarinet + strings) | A' (16, violin + clarinet) -> loops to Intro.
"""
import sys, random
import numpy as np
from scipy.signal import fftconvolve, butter, sosfilt
from scipy.io import wavfile

SR = 44100
BPM = 100
BEAT = 60.0 / BPM
SWING = 0.5                       # where the off-beat eighth lands (0.5 = straight, as ragtime was played)
SF2 = 'sf/GeneralUser-GS/GeneralUser-GS.sf2'
rng = random.Random(1893)

def n(name):
    """'C5' / 'F#4' / 'Bb3' -> MIDI."""
    base = {'C': 0, 'D': 2, 'E': 4, 'F': 5, 'G': 7, 'A': 9, 'B': 11}[name[0]]
    i = 1
    while i < len(name) and name[i] in '#b':
        base += 1 if name[i] == '#' else -1
        i += 1
    return base + 12 * (int(name[i:]) + 1)

def swing(b):
    whole = np.floor(b); f = b - whole
    return whole + (f / 0.5 * SWING if f <= 0.5 else SWING + (f - 0.5) / 0.5 * (1 - SWING))

def sec(b):
    return swing(b) * BEAT

# ---------------------------------------------------------------- harmony
CH = {  # chord -> (root, fifth, chord tones for the right-hand "pah")
    'F':    ('F2', 'C3', ['A3', 'C4', 'F4']),
    'F7':   ('F2', 'C3', ['A3', 'Eb4', 'F4']),
    'F/C':  ('C3', 'F2', ['A3', 'C4', 'F4']),
    'D7':   ('D3', 'A2', ['F#3', 'C4', 'D4']),
    'Gm':   ('G2', 'D3', ['G3', 'Bb3', 'D4']),
    'G7':   ('G2', 'D3', ['F3', 'B3', 'D4']),
    'C7':   ('C3', 'G2', ['E3', 'Bb3', 'C4']),
    'A7':   ('A2', 'E3', ['G3', 'C#4', 'E4']),
    'Dm':   ('D3', 'A2', ['F3', 'A3', 'D4']),
    'Bb':   ('Bb2', 'F2', ['F3', 'Bb3', 'D4']),
    'Bb7':  ('Bb2', 'F2', ['F3', 'Ab3', 'D4']),
    'Bbm6': ('Bb2', 'F2', ['F3', 'G3', 'Db4']),
    'Bb/F': ('F2', 'Bb2', ['F3', 'Bb3', 'D4']),
    'Eb':   ('Eb3', 'Bb2', ['G3', 'Bb3', 'Eb4']),
    'Ebm':  ('Eb3', 'Bb2', ['Gb3', 'Bb3', 'Eb4']),
    'Cm7':  ('C3', 'G2', ['Eb3', 'G3', 'Bb3']),
}

INTRO = ['F', 'F', 'C7', 'C7']
A_CH = ['F', 'D7', 'Gm', 'C7', 'F', 'A7', 'Dm', 'G7|C7',
        'F', 'F7', 'Bb', 'Bbm6', 'F/C', 'D7', 'G7|C7', 'F']
B_CH = ['Bb', 'Bb', 'F7', 'F7', 'F7', 'F7', 'Bb', 'Bb7',
        'Eb', 'Ebm', 'Bb/F', 'G7', 'Cm7', 'F7', 'Bb', 'C7']

A_MEL = [
    'C5:.5 A4:.5 C5:.5 F5:1.5 E5:1',          # the hook: F lands off the beat and ties over (cakewalk syncopation)
    'D5:1.5 C5:.5 A4:1 F#4:1',
    'G4:.5 A4:.5 Bb4:.5 D5:.5 G5:1.5 F5:.5',
    'E5:1 D5:.5 C5:.5 Bb4:1 G4:1',
    'A4:.5 C5:.5 F5:.5 A5:1.5 G5:1',
    'G5:1 E5:.5 C#5:.5 A4:2',
    'D5:.5 E5:.5 F5:.5 D5:.5 A5:2',
    'G5:1 F5:.5 D5:.5 E5:1 C5:1',
    'C5:.5 A4:.5 C5:.5 F5:1.5 E5:1',
    'Eb5:1 C5:.5 A4:.5 Eb5:2',
    'D5:.5 C5:.5 Bb4:.5 D5:.5 F5:1.5 D5:.5',
    'Db5:1.5 C5:.5 Bb4:1 G4:1',
    'A4:.5 C5:.5 F5:.5 A5:.5 C6:1.5 A5:.5',
    'A5:1 F#5:.5 D5:.5 C5:1 A4:1',
    'G5:.5 F5:.5 D5:.5 B4:.5 C5:.5 E5:.5 G5:.5 Bb5:.5',
    'A5:.5 G5:.5 F5:1 r:2',
]
B_MEL = [
    'F5:2 D5:1 Bb4:1',
    'C5:.5 D5:.5 F5:1 D5:2',
    'Eb5:2 C5:1 A4:1',
    'Bb4:.5 C5:.5 Eb5:1 C5:2',
    'A4:1 C5:1 F5:1 Eb5:1',
    'D5:1.5 Eb5:.5 C5:2',
    'D5:2 F5:1 Bb5:1',
    'Ab5:2 F5:1 D5:1',
    'G5:2 Eb5:1 Bb4:1',
    'Gb5:2 Eb5:1 Bb4:1',
    'F5:1.5 D5:.5 Bb4:1 D5:1',
    'F5:1.5 D5:.5 B4:2',
    'C5:.5 D5:.5 Eb5:.5 G5:.5 Bb5:1.5 G5:.5',
    'A5:1 F5:1 Eb5:1 C5:1',
    'D5:2 Bb4:2',
    'r:1 C5:.5 D5:.5 E5:.5 G5:.5 Bb5:.5 G5:.5',
]
# A' ending: hold the tonic instead of the little tag, so the loop breathes into the intro vamp
A2_MEL = A_MEL[:15] + ['A5:1 F5:3']

def parse(bars, start_bar):
    out = []
    for i, bar in enumerate(bars):
        b = (start_bar + i) * 4.0
        for tok in bar.split():
            name, d = tok.split(':'); d = float(d)
            if name != 'r':
                out.append((b, d, n(name)))
            b += d
        assert abs(b - (start_bar + i + 1) * 4.0) < 1e-6, (i, bar)
    return out

# ---------------------------------------------------------------- arrangement
# Each event: (start_beat, dur_beats, key, velocity, channel)
ev = []
def add(b, d, k, v, ch, legato=0.92):
    jitter = rng.uniform(-0.012, 0.012) if ch != 9 else rng.uniform(-0.006, 0.006)
    ev.append((b, d * legato, k, int(np.clip(v + rng.randint(-5, 5), 1, 127)), ch, jitter))

chords = INTRO + A_CH + B_CH + A_CH
BARS = len(chords)
SEC_A, SEC_B, SEC_A2 = 4, 20, 36

PIANO, PMEL, BASS, CLAR, VIOL, STR, HORN, DRUM = 0, 1, 2, 3, 4, 5, 6, 9

for bar, c in enumerate(chords):
    halves = c.split('|')
    sect = 'B' if SEC_B <= bar < SEC_A2 else 'A'
    soft = sect == 'B'
    for h, cname in enumerate(halves):
        root, fifth, tones = CH[cname]
        span = 4 // len(halves)
        for k in range(0, span, 2):
            beat = bar * 4 + h * span + k
            bass = n(root) if (k == 0 or len(halves) > 1) else n(fifth)
            # piano "oom" (left hand, octave) and "pah" (chord)
            add(beat, 1, bass, 66 if not soft else 56, PIANO, 0.8)
            add(beat, 1, bass - 12, 48 if not soft else 40, PIANO, 0.8)
            for t in tones:
                add(beat + 1, 0.5, n(t), 50 if not soft else 42, PIANO, 0.7)
            # pizzicato bass under the "oom"
            add(beat, 1, bass - 12, 78, BASS, 0.9)
        if soft:   # sustained strings and horns pad in the trio
            for t in tones:
                add(bar * 4 + h * span, span, n(t), 42, STR, 1.0)
            add(bar * 4 + h * span, span, n(tones[0]), 36, HORN, 1.0)

    # the chuff: brushed eighths, accent on the beat, the off-beat lighter; a swish on 2 and 4.
    # The trio eases off to a light tap on each beat, so the train "slows" for the middle section.
    if soft:
        for k in range(4):
            add(bar * 4 + k, 0.4, 38, 40 if k % 2 == 0 else 32, DRUM, 1.0)
        continue
    for k in range(8):
        beat = bar * 4 + k * 0.5
        on = k % 2 == 0
        add(beat, 0.4, 38, (54 if k % 4 == 0 else 44) if on else 30, DRUM, 1.0)
        if k in (2, 6):
            add(beat, 0.8, 40, 34, DRUM, 1.0)   # brush slap/swirl
    if bar % 2 == 1:
        add(bar * 4 + 3.5, 0.5, 42, 26, DRUM, 1.0)

# intro: a little piano pickup figure in the right hand over the vamp
intro_lick = parse(['r:2 A4:.5 C5:.5 F5:1', 'E5:.5 F5:.5 A5:1 r:2',
                    'r:2 G4:.5 Bb4:.5 E5:1', 'D5:.5 E5:.5 G5:.5 Bb5:.5 G5:1 E5:1'], 0)
for b, d, k in intro_lick:
    add(b, d, k, 72, PMEL, 0.85)

# A: melody in the piano right hand, with a soft clarinet echo an octave down on the second half
for b, d, k in parse(A_MEL, SEC_A):
    add(b, d, k, 76, PMEL, 0.88)
    add(b, d, k + 12, 30, PMEL, 0.6)     # light octave sparkle
def chord_at(beat):
    """Pitch classes of the chord sounding at a beat."""
    bar = int(beat // 4); halves = chords[bar].split('|')
    root, fifth, tones = CH[halves[int((beat % 4) // (4 / len(halves)))]]
    return {n(x) % 12 for x in [root, fifth] + tones}

def answer_note(k, beat):
    """The violin's answer: the nearest chord tone a third or more above the melody (below if that's too high)."""
    pcs = chord_at(beat)
    up = next(m for m in range(k + 3, k + 10) if m % 12 in pcs)
    return up if up <= n('D6') else next(m for m in range(k - 3, k - 10, -1) if m % 12 in pcs)

# B (trio): clarinet sings the tune as written; violin answers in the long notes with a chord tone
for b, d, k in parse(B_MEL, SEC_B):
    add(b, d, k, 70 if k > n('G5') else 80, CLAR, 0.97)
    if d >= 2:
        add(b + 1, d - 1, answer_note(k, b + 1), 40, VIOL, 0.95)
# A': violin lead with the clarinet an octave below (no piano doubling, so the last strain doesn't swell)
for b, d, k in parse(A2_MEL, SEC_A2):
    add(b, d, k, 72, VIOL, 0.97)
    add(b, d, k - 12, 44, CLAR, 0.95)

LOOP_BEATS = BARS * 4
LOOP_SEC = sec(LOOP_BEATS)

# ---------------------------------------------------------------- render
PROGRAMS = {PIANO: (0, 0), PMEL: (0, 0), BASS: (0, 45), CLAR: (0, 71), VIOL: (0, 40),
            STR: (0, 49), HORN: (0, 60), DRUM: (128, 40)}
STEMS = {'piano': [PIANO], 'pmel': [PMEL], 'bass': [BASS], 'clar': [CLAR], 'viol': [VIOL], 'pad': [STR, HORN], 'drum': [DRUM]}

TOTAL = int((2 * LOOP_SEC + 4.0) * SR)   # two passes + tail; we keep the second pass

def render(channels):
    import tinysoundfont as tsf   # only the old General MIDI render needs it; render_real.py imports this file for the notes
    s = tsf.Synth(samplerate=SR, gain=-6)
    sf = s.sfload(SF2)
    for ch in channels:
        bank, prog = PROGRAMS[ch]
        s.program_select(ch, sf, bank, prog, is_drums=(ch == DRUM))
        s.control_change(ch, 91, 0); s.control_change(ch, 93, 0)
    msgs = []
    for p in range(2):
        for b, d, k, v, ch, j in ev:
            if ch not in channels: continue
            t_on = p * LOOP_SEC + sec(b) + j
            t_off = p * LOOP_SEC + sec(b + d) + j
            msgs.append((max(0, int(t_on * SR)), 1, ch, k, v))
            msgs.append((max(0, int(t_off * SR)), 0, ch, k, 0))
    msgs.sort(key=lambda m: (m[0], m[1]))
    out = np.zeros((TOTAL, 2), np.float32)
    pos = 0
    for t, on, ch, k, v in msgs + [(TOTAL, -1, 0, 0, 0)]:
        if t > pos:
            out[pos:t] = np.frombuffer(s.generate(t - pos), dtype=np.float32).reshape(-1, 2)
            pos = t
        if on == 1: s.noteon(ch, k, v)
        elif on == 0: s.noteoff(ch, k)
    return out

def whistle(dur=2.6):
    """A distant three-chime steam whistle: breathy partials sliding up into pitch, then a falling-off release."""
    t = np.arange(int(dur * SR)) / SR
    env = np.clip(t / 0.18, 0, 1) * np.clip((dur - t) / 0.9, 0, 1) ** 1.5
    bend = 1 - 0.035 * np.exp(-t / 0.12)
    sig = np.zeros_like(t)
    for f in (n_f for n_f in (440 * 2 ** ((m - 69) / 12) for m in (n('D5'), n('F5'), n('A5')))):
        ph = 2 * np.pi * np.cumsum(f * bend) / SR
        sig += np.sin(ph) + 0.18 * np.sin(2 * ph) + 0.06 * np.sin(3 * ph)
    noise = np.random.default_rng(7).standard_normal(len(t))
    noise = sosfilt(butter(2, [1200, 4200], 'band', fs=SR, output='sos'), noise)
    sig = (sig / 3 + 0.35 * noise) * env
    sig = sosfilt(butter(2, 3200, 'low', fs=SR, output='sos'), sig)   # distance
    return (sig / np.abs(sig).max()).astype(np.float32)

def peaking(x, f0, db, q):
    """RBJ peaking EQ."""
    A = 10 ** (db / 40); w0 = 2 * np.pi * f0 / SR; al = np.sin(w0) / (2 * q)
    b = [1 + al * A, -2 * np.cos(w0), 1 - al * A]; a = [1 + al / A, -2 * np.cos(w0), 1 - al / A]
    sos = np.array([[*(np.array(b) / a[0]), 1, a[1] / a[0], a[2] / a[0]]])
    return sosfilt(sos, x, axis=0)

def master(x):
    """Roll off sub rumble and the very top."""
    x = sosfilt(butter(2, 45, 'high', fs=SR, output='sos'), x, axis=0)
    return sosfilt(butter(1, 14000, 'low', fs=SR, output='sos'), x, axis=0)

def reverb_ir(rt60=1.9, pre=0.025, length=3.2, seed=0):
    r = np.random.default_rng(seed)
    t = np.arange(int(length * SR)) / SR
    decay = np.exp(-6.9 * t / rt60)
    ir = np.zeros((len(t) + int(pre * SR), 2))
    for c in range(2):
        x = r.standard_normal(len(t)) * decay
        # darker tail: progressively low-passed
        x = sosfilt(butter(1, 5000, 'low', fs=SR, output='sos'), x)
        ir[int(pre * SR):, c] = x
    return ir / np.sqrt((ir ** 2).sum(0))

if __name__ == '__main__':
    print(f'bars={BARS} loop={LOOP_SEC:.3f}s')
    stems = {}
    for name, chs in STEMS.items():
        stems[name] = render(chs); print('rendered', name, float(np.abs(stems[name]).max()))

    #          gain   pan(-1..1)  reverb send
    MIX = {'piano': (0.85, -0.10, 0.20), 'pmel': (1.50, -0.05, 0.28), 'bass': (0.85, 0.0, 0.10),
           'clar': (1.30, 0.25, 0.30), 'viol': (0.62, -0.25, 0.32), 'pad': (0.40, 0.0, 0.40),
           'drum': (3.6, 0.15, 0.18)}
    # tone: scoop the boxy low-mids out of the accompaniment, give the melody some presence
    EQ = {'piano': [(350, -2.5, 1.0)], 'pad': [(350, -3.0, 1.0)],
          'pmel': [(3000, 2.0, 0.8)], 'clar': [(3000, 2.5, 0.8)], 'viol': [(2800, 2.0, 0.8)]}
    for name, bands in EQ.items():
        for f0, db, q in bands:
            stems[name] = peaking(stems[name], f0, db, q)
    dry = np.zeros((TOTAL, 2)); send = np.zeros((TOTAL, 2))
    for name, (g, pan, rv) in MIX.items():
        x = stems[name].astype(np.float64)
        mono = x.mean(1, keepdims=True)
        L = np.cos((pan + 1) * np.pi / 4) * np.sqrt(2); R = np.sin((pan + 1) * np.pi / 4) * np.sqrt(2)
        x = np.hstack([x[:, :1] * 0.5 + mono * 0.5 * L, x[:, 1:] * 0.5 + mono * 0.5 * R])
        dry += x * g * (1 - rv * 0.5)
        send += x * g * rv
    ir = reverb_ir()
    wet = np.stack([fftconvolve(send[:, c], ir[:, c])[:TOTAL] for c in range(2)], 1)
    mix = master(dry + wet * 0.9)

    a = int(round(LOOP_SEC * SR)); b = a + int(round(LOOP_SEC * SR))
    loop = mix[a:b]
    rms = np.sqrt((loop ** 2).mean())
    norm = 10 ** (-19 / 20) / rms                     # quiet background level
    peak = np.abs(loop).max() * norm
    if peak > 0.89: norm *= 0.89 / peak
    loop *= norm
    print('peak', np.abs(loop).max(), 'samples', len(loop))
    wavfile.write('out/stand-clear-two-step.wav', SR, (loop * 32767).astype(np.int16))
    # a two-pass check file to hear the seam
    wavfile.write('out/seam-check.wav', SR, (np.vstack([loop[-6 * SR:], loop[:6 * SR]]) * 32767).astype(np.int16))

    # the whistle is now a separate one-shot for the game to play now and then (e.g. on a departure),
    # at the same scale as the music file and about half the level it had in the old mix
    w = whistle()
    x = np.zeros((len(w) + int(3.6 * SR), 2))
    x[:len(w), 0] = w * 0.8
    x[220:220 + len(w), 1] = w * 0.6
    g, rv = 0.025, 0.85
    wet = np.stack([fftconvolve(x[:, c] * g * rv, ir[:, c])[:len(x)] for c in range(2)], 1)
    ws = master(x * g * (1 - rv * 0.5) + wet * 0.9) * norm
    fade = np.ones(len(ws)); fade[-SR:] = np.linspace(1, 0, SR)
    ws *= fade[:, None]
    print('whistle peak', np.abs(ws).max())
    wavfile.write('out/distant-whistle.wav', SR, (ws * 32767).astype(np.int16))
