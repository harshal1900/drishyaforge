# Audio, voice and supplied media

Code: `engine/media/`, `engine/audio/`. Nothing here has been run on real media yet; see "Not verified".

## Importing files

`probe(file)` in `engine/media/probe.mjs` reads the file's signature and requires it to match the extension. Accepted: PNG, JPEG, WebP, GIF; MP4, MOV, M4V, WebM, MKV; WAV, MP3, M4A, AAC, FLAC, OGG, Opus; TTF, OTF, WOFF, WOFF2; TXT, MD, SRT, VTT, JSON. Refused with `BAD_MEDIA`: archives, SVG, anything else, and files over the limits in `LIMITS` (size, 4 hours, 8192 px for video, 16384 px and 80 megapixels for images). Video and audio facts come from Remotion's ffprobe, limited to local files.

`engine/media/transform.mjs` builds argument arrays for proxy, constant-frame-rate and audio-extract copies. Outputs are always new files.

## Transcripts and cuts

- `transcriptOps(assetId, text, format)` turns SRT, VTT or word-timing JSON into a `setTranscript` operation. JSON may be `[{word,start,end}]`, `{words}` or `{segments}`.
- No transcription tool is included. A whisper.cpp you installed is used by `transcribeLocal`, and a Montreal Forced Aligner by `alignLocal` ([environment variables](../engine/audio/recognisers.mjs)); `registerTranscriber` accepts other local adapters. Otherwise the capability reports unavailable.
- `proposeCuts(segments, {sceneId, layerId, from, to})` proposes `cutSourceRanges` for long silences, fillers (um, uh, erm) and immediate restarts. It never takes part of a word, leaves a longer pause after a sentence, and gives up a cut rather than lose a short word. Applying it makes a new revision, so it can be undone. Without word timings only gaps between segments are cut. Review repeats: they can be deliberate. `proposeCutOps(doc, assetId)` covers every scene using a clip.

## Voice

`voiceCapabilities(backend)` says what a backend can perform.

| Delivery | Kokoro (local, default `am_puck`) | Your own recording | Expressive provider |
| --- | --- | --- | --- |
| conversational | yes | yes | if it lists it |
| quiet, whisper, excited, serious, sad, emphatic | no | yes | if it lists it |

Kokoro offers voice, speed (0.5 to 2) and pauses between lines. Emphasis works only through wording and punctuation. Volume or speed changes are never presented as an emotion. Outside speech services (OpenAI-compatible and ElevenLabs, off until you configure them) are used by narration renders; see [PROVIDERS.md](PROVIDERS.md). `registerExpressiveProvider` still accepts local, free adapters of your own, and a named person has to enable it. Voice cloning needs a consent record (speaker, by, date, scope) and a provider that declares it.

Hear one line: `node engine/audio/preview.mjs --text "Hello there." --voice am_puck --speed 1` (needs the voice add-on).

## Mixing

- `planMix(doc)` lists every sound on the edited timeline with gain, fades and ducking; `trackGain(plan, track, seconds)` is the curve a renderer follows. Targets come from `doc.audio.mix` (default -16 LUFS, -1 dBTP, duck -12 dB). Music ducks under narration and transcribed speech. A clip's own sound ducks under narration unless the project uses the original voice. A clip without a transcript raises a warning.
- The ducking level is relative to each file's own loudness. Check speech against music by ear or measurement.
- `loudnormFilter`, `measureArgs` and `parseLoudnorm` build a two-pass EBU R128 normalisation.
- Remotion's ffmpeg has `loudnorm` but no `highpass`, `afftdn` or `equalizer`, so noise reduction and EQ return `UNSUPPORTED` unless you pass the filter list of a full ffmpeg you installed. Clean-up writes a new file.

### One mixer

Every render is mixed by `ffmpegMixArgs` (`engine/audio/ffmpeg-mix.mjs`): timeline projects through `planMix`, episodes (`npm run video` via `scripts/soundtrack.mjs`, and `scripts/chunks.mjs`) through `planSoundtrack`. The composition draws the picture only. It still plays sound in previews (`npm run preview -- … --scene=`, Remotion Studio, a player), which is not the mix.

- A project with neither `audio.tracks` nor clean-up keeps the composition's levels: ducking ramps of 0.3 and 0.5 s, gaps not bridged, no default clip fades. With either, the ramps are 0.33 and 0.47 s and short gaps stay ducked, so adding a first track changes the dips slightly.
- Compared with the composition, `in`, `speed` and `duration` on music and effects are now applied, a narration take stops at its planned length, and an explicit clip `fadeOut` no longer silences its crossfade tail.
- Music loops on the whole file. The composition looped it in whole video frames.
- The mix runs through `runMix`, which puts a long filter graph in a file (`-/filter_complex`, or `-filter_complex_script` on an ffmpeg older than 7) and mixes more than 64 inputs, or very long input lists, in batches. This keeps commands within Windows' 32767 characters.
- Gains change once per audio frame that ffmpeg decodes, not once per sample.

In episode videos, looping music now keeps its ducking and fades on the video's clock (`engine/audio/curves.mjs` and `src/Episode.tsx`). Before, the curve restarted with each loop, so videos longer than the music track sound different now.

## Not verified

No media has been processed: no probe, mix, narration or render of real files. The tests in `test/media-intake.test.mjs`, `test/audio-planning.test.mjs` and `test/audio-ducking.test.mjs` use stand-ins. To verify later: import one real file of each type, compare ffprobe output for rotated phone footage, listen to a looped-music render past two loops, and measure loudness and true peak of an export.
