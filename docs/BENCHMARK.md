# Long-form benchmark

One run each at 1 and 5 minutes on an Intel i7-8559U (8 threads), 16 GB, macOS, 4:5 at 30 fps. Other programs were not closed, so expect some noise. Episodes are **synthetic** filler with the recurring characters Pip and Moss (dialogue on four sets, headline, comparison, list, diagram and closing scenes), with generated music and effects. They measure the machine, not the quality of a video.

## Measured

| | 1 minute (59 s, 8 scenes) | 5 minutes (302 s, 39 scenes) |
| --- | --- | --- |
| Narration and sounds, nothing cached | 61 s | 133 s |
| Single render, captions and checks | 187 s | 684 s |
| By scene, nothing cached | 182 s | 1004 s |
| – of which scenes / sound pass / joining | 135 / 39 / 8 s | 712 / 258 / 34 s |
| By scene, nothing changed | 9 s | 31 s |
| By scene, one line changed | 88 s | 278 s |
| Peak memory, single / by scene | 1.7 / 2.0 GB | 2.3 / 1.9 GB |
| Peak temporary disk | 0.1 GB | 1.4 GB |
| Finished file | 12 MB | 57 MB |
| Kept scene and sound cache | 36 MB | 167 MB |

The 1-minute narration time was 24 s in an earlier attempt on a shorter sample, so model start-up and machine load matter. Memory is resident size summed over processes, sampled each second: shared memory counts twice and short spikes can be missed. Time by scene excludes narration.

## Estimates (not tested)

Straight-line scaling from the 5-minute run.

| | 15 min | 30 min | 60 min |
| --- | --- | --- | --- |
| Narration | 7 min | 13 min | 27 min |
| Single render | 34 min | 68 min | 2.3 h |
| By scene, nothing cached | 50 min | 100 min | 3.3 h |
| After a one-line change | 13 min | 25 min | 50 min |
| Finished file | 0.2 GB | 0.3 GB | 0.7 GB |
| Temporary disk | 4 GB | 9 GB | 17 GB |

Temporary disk grew faster than length between 1 and 5 minutes and the cause was not investigated, so treat that row as the least reliable.

## Checks passed

- Joined and single renders: same frame count (1,776 and 9,063) and sound length within 1 ms; every frame within 3.8 of 255 on a 108-pixel-wide comparison, joins included. Captions identical.
- Stopped with a kill after two scenes, then run again: both were reused (1 minute only).
- One line changed: only its scene rendered. With a line 3.8 s longer, earlier captions stayed, later ones moved exactly 3.8 s, and the other 7 scenes were reused.
- Automatic checks (size, frame rate, length, sound, loudness, silence, clipping) passed on the joined videos.
- Shape samples: a 9:16 scene and a 16:9 scene, half size, without music. Without music the clips have quiet gaps between lines; the full story with music has almost none.

Not checked: how anything sounds or looks to a person; sound compared sample by sample; a stop during narration, sound or joining; a full 9:16 or 16:9 render; Linux or Windows.

## Findings

1. **The sound pass dominates small edits:** 220 of 278 s. It re-plays the whole video in the browser to mix audio.
2. **Cold rendering by scene is 47% slower than one pass at 5 minutes:** the browser restarts its setup for every scene, and the sound is a second pass.
3. **Narration is not resumable:** its index is written only at the end, so a stop re-records everything (read from the code, not tested).
4. **Any engine change discards every cached scene**, and old cache files are never removed.
5. **Scenes fade in but never fade out.** This was already so in the released engine; fixing it changes existing videos.
6. In 9:16, captions sit at the very bottom, where phone apps usually put their own buttons.

## Recommended next step

Mix the sound directly from the narration, music and effect files instead of a browser pass (finding 1), keep one browser open across scenes (2), and save the narration index after each line (3). Then repeat the 5-minute run; if a one-line change takes under 90 s, try 15 minutes.

## Effort

Rendering uses no model. The 5-minute episode file is 25 KB and was written by a script. For the agent session that built and ran this benchmark, the session log showed about 25,000 output tokens and 3.4 million cached-input tokens over 14 model calls, with 220,000–255,000 tokens of context, up to the point of the shape checks. It carries a long earlier conversation, so a fresh session would use much less.

## Repeat it

```bash
sh scripts/bench/run.sh 1 interrupt
sh scripts/bench/run.sh 5
```

To render your own episode by scene: `node scripts/chunks.mjs <folder> portrait`.
