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

## Rebuild-speed changes (5-minute case, one run)

The sound is now mixed straight from its files, one browser is shared by all scenes, and each narration line is saved as soon as it is recorded. The tables above are from before these changes.

| | Before | After |
| --- | --- | --- |
| One line changed | 278 s | **80 s** (target: under 90 s) |
| – prepare / scene / sound / join | 4 / 24 / 220 / 31 s | 5 / 27 / 4 / 45 s |
| By scene, nothing cached (narration excluded) | 1004 s | 745 s |
| Peak memory, nothing cached | 1.9 GB | 1.7 GB |
| Peak temporary disk | 1.4 GB | 0.1 GB |

Checks on the new output:

- Pictures against the earlier single render: same 9,063 frames, every frame within 3.8 of 255.
- Sound against that render's sound: the difference is 36 dB below the signal; the worst second, in the closing fade, 21 dB below.
- Automatic checks passed after the one-line edit, which rendered 1 of 39 scenes and changed only its caption.
- Narration killed after 5 lines and restarted recorded only the other 16.
- The older solar-system example gives identical sampled frames and audio.
- One 9:16 scene sample: captions sit above the bottom fifth and clear the right edge.

The 80 s leaves a 10 s margin on one run, on this machine. Joining is now the largest part and varied from 31 to 45 s.

## Open findings

1. **Music ducking drifts after the first loop (present in the released engine).** The volume curve restarts every time the music loops (16 s for the calm track, 8 s for the playful one), so later dips do not follow the speech and the fade-in repeats. The direct mix copies this on purpose; fixing it changes how existing videos sound.
   *Later (2026-12-23):* the code now follows the video's clock in both the renderer and the direct mix. Not yet run or listened to.
2. **Scenes fade in but never fade out**, also already in the released engine.
3. In 9:16, captions now cover the soil mound where the example's seedling grows. The phone-app margins are conventional values, not checked on a device or against platform rules.
4. Any engine change discards every cached scene, and old cache files are never removed.
5. The single-pass render still mixes sound in the browser.

## Effort

Rendering uses no model. The 5-minute episode file is 25 KB and was written by a script. For the agent session that built and ran this benchmark, the session log showed about 25,000 output tokens and 3.4 million cached-input tokens over 14 model calls, with 220,000–255,000 tokens of context, up to the point of the shape checks. It carries a long earlier conversation, so a fresh session would use much less.

## Repeat it

```bash
sh scripts/bench/run.sh 1 interrupt
sh scripts/bench/run.sh 5
```

To render your own episode by scene: `node scripts/chunks.mjs <folder> portrait`.
