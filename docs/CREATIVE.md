# Creative studio: profiles, genres, characters and audio

## Architecture

```
profiles/<name>.json ─┐
project.json          ├─ scripts/lib/creative.mjs ─▶ out/resolved/{episode,project}.json
episode.json          │        (validate, merge)              │
characters/<id>.json ─┘                                       ▼
                     tts/narrate.mjs (a voice per speaker) ─▶ narration.json (timings, mouth levels)
                                                              ▼
                     Remotion: src/Episode.tsx ─ scene registry (src/registry.ts)
                                                              ▼
                     .mp4 + .srt + .json (metadata) ─▶ scripts/check.mjs
```

- **Layers, weakest first:** `config/studio.json`, the profile, `project.json` (`video` overrides), the episode's own `style`.
- **Backward compatible:** an episode with no `profile`, `video` or `cast` is rendered exactly as before.
- **Agent independent:** plain JSON files and npm commands. No model or provider is called to plan or render.

## Capability matrix

| Genre | Profile | Scenes | State |
| --- | --- | --- | --- |
| Tutorial | `tutorial` | story, code, appdemo, recording, compare | Existing scenes; profile is new |
| Educational explainer | `explainer` | story, hook, exchange, closing | Existing scenes; the solar system example |
| Product demo | `product-demo` | appdemo, recording, story, closing | Existing scenes; needs your own captures |
| Visual presentation | `presentation` | story (headline, tree, compare), closing | Profile only; no dedicated slide scene yet |
| Documentary style | `documentary` | story (pictures with camera moves), closing | Profile only; no archive or footage tools |
| Character story | `character-story` | dialogue, closing | New: 2D characters and dialogue |

| Setting | Choices | Limits |
| --- | --- | --- |
| Aspect ratio | landscape 16:9, portrait 4:5, vertical 9:16, square 1:1 | Vertical and square: `dialogue` only |
| Palette, typography | any colours and installed fonts | Keep backgrounds dark: older scenes assume light text |
| Background | grid, plain | |
| Pacing | lead, gap and tail seconds | |
| Transition | zoom, fade, slide, cut | Entrance only: scenes fade, slide or zoom in, not out |
| Captions | on/off, top/bottom, size, speaker names | English timing is partly estimated |
| Voice | any English Kokoro voice, per speaker, with speed | Other languages: captions only (`"engine": "none"`) |
| Music | off (default), generated `calm` or `playful`, or your file | Your file needs a licence record |

## Profiles

In `project.json`: `"profile": "character-story"`, plus optional `"video": {…}` with any profile field to change. `"duration"`, `"platforms"` or `"formats"`, and `"voice"` in `project.json` win over the profile. A new profile is a new file in `profiles/`; `npm test` checks it.

## Characters and dialogue

A character is a file in `characters/`: name, voice, body (`kid` or `robot`) and colours. An episode casts them, so the same look and voice carry across scenes and episodes:

```json
{"cast": {"pip": {"character": "pip"}, "moss": {"character": "moss"}},
 "scenes": [{"id": "garden", "template": "dialogue", "props": {"background": "garden"},
   "dialogue": [{"who": "pip", "say": "Why is nothing happening?", "expression": "worried", "pose": "point"}]}]}
```

Expressions: neutral, happy, sad, surprised, worried. Poses: rest, wave, point, think, cheer. `react` changes a listener; `sprout` (0 to 1) grows the seedling in the scene.

**Limits.** These are simple drawn 2D figures, not cinematic or generated video. The mouth opens with the loudness of the recording; it is **not lip-sync**. The local voices have little emotion, and an expression changes the drawing, not the voice. Lines play one after another; nobody interrupts.

## Music and sound

Music and effects are off in every profile. Turn music on with `"video": {"audio": {"music": {"enabled": true, "track": "playful"}}}`, or `--music=playful` / `--music=off` on the command line. `volume`, `duckedVolume` (under speech), `fadeInSeconds`, `fadeOutSeconds`, and `effects.enabled` can be set. Generated tracks are made by `scripts/sound.mjs`. For your own file use `"track": "file:assets/song.wav"` with `"license": {"title", "author", "source", "license"}`; the record is copied into the video's metadata. It records your claim and does not verify it.

Episodes without a profile keep their earlier music.

## Commands

```bash
npm run preview -- examples/slow-seed               # contact sheet, no video
npm run preview -- examples/slow-seed --scene=ask   # short half-size clip of one scene
npm run video -- examples/slow-seed vertical --music=playful
```

## Roadmap (not built)

1. More character parts (hair, outfits, ages), side views, walking and entrances.
2. Dedicated slide, timeline, chart and map scenes for presentations and documentaries.
3. A story outline to draft-dialogue step, reviewed by a person before recording.
4. Light themes, more transitions, per-genre caption styles.
5. Mouth shapes from phonemes, then optional local tools for other languages and voices.
6. Optional providers for artwork, voice or video, off by default and only with approval.
