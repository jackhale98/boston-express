# Stand Clear: music files

Three versions of "The Express Office Two-Step". Each is exactly 124.8 s (5,503,680 samples at 44.1 kHz), and all three share the same bars. Any moment in one version matches the same moment in the others, so the game can switch between them without restarting the music.

| File | Screen | Sound |
| --- | --- | --- |
| `stand-clear-office` | Office | The full two-step: upright piano, double bass, clarinet, violin and a shaker "chuff" |
| `stand-clear-line` | Board | "Open Line": folk harp, double bass, violin and flute; slower-feeling and spacious |
| `stand-clear-ledger` | Almanac, Timetable | "Ledger": quiet upright piano alone |
| `distant-whistle` | Occasional | A one-shot cue: at most once a day, or on a notable departure |

Use the `.ogg` files on Chrome and Firefox and the `.m4a` files on Safari. Loudness is about −16.5, −17 and −18 LUFS, so switching versions never jumps in volume. Play the music at a gain of about 0.3 so it stays under the station bell.

## Looping and switching (Web Audio)

Keep one clock. When the screen changes, start the new version at the current position in the loop and crossfade over about 1.5 s. Only the outgoing and incoming versions play at once.

```js
const LOOP = 124.8;
let t0;                                   // ctx time when the music started
function play(buffer, fadeIn = 1.5) {
  const src = ctx.createBufferSource(), g = ctx.createGain();
  src.buffer = buffer; src.loop = true; src.loopStart = 0; src.loopEnd = LOOP;   // loopEnd skips AAC padding
  t0 ??= ctx.currentTime;
  const offset = (ctx.currentTime - t0) % LOOP;
  g.gain.setValueAtTime(0, ctx.currentTime);
  g.gain.linearRampToValueAtTime(1, ctx.currentTime + fadeIn);
  src.connect(g).connect(musicBus); src.start(ctx.currentTime, offset);
  return { src, g };
}
function stop({ src, g }, fadeOut = 1.5) {
  g.gain.setValueAtTime(g.gain.value, ctx.currentTime);
  g.gain.linearRampToValueAtTime(0, ctx.currentTime + fadeOut);
  src.stop(ctx.currentTime + fadeOut + 0.05);
}
```

Each decoded version takes about 44 MB of memory. Decode a version the first time its screen is opened, and release versions that haven't been used for a while.

## Credits and licence

The instruments are real recordings from Versilian Studios' VSCO 2 Community Edition and VCSL, both released under CC0 1.0. No attribution is required, but the Upright Piano's notes encourage crediting its sampler, Simon Dalzell of Ivy Audio, and Versilian Studios. A credits line could read:

> Music performed with samples from VSCO 2 CE and VCSL by Versilian Studios (CC0); upright piano sampled by Simon Dalzell (Ivy Audio).

## Rebuilding

`compose.py` holds the tune, chords and Office arrangement. The double bass plays from one loudness layer of its samples, each pluck evened to the same attack and mixed 8 dB under the lead, so no single note jumps out; and the violin's soft and loud recordings, once swapped, play the right way round, so its quiet answers in the trio are quiet again (December 2026). `render_real.py` holds the Board and Almanac arrangements, the sample player and the mix. To rebuild, clone the two sample repositories (only the instrument folders listed in `render_real.py` are needed) and run `python3 render_real.py`. After replacing the files, raise `MUSIC_EDITION` in `src/lib/music.svelte.ts` and the `MUSIC` cache name in `src/service-worker.ts`, so players get the new recording.
