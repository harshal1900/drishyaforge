# Episode format

Profiles, character dialogue and music options are described in [CREATIVE.md](CREATIVE.md); what comes next is in [ROADMAP.md](ROADMAP.md).

A folder with these files. `examples/` holds a complete one.

```
project.json       what the video is for
episode.json       script and visuals
sources.json       where the facts come from
thumbnails.json    cover images
assets/            your pictures (optional)
publish/           youtube.md, linkedin.md
(results go to outputs/<id>/ in the workspace)
```

## project.json

```json
{"title": "…", "subject": "…", "keywords": ["…"], "audience": "curious adults", "language": "en",
 "duration": {"targetSeconds": 60}, "platforms": ["youtube", "linkedin"],
 "voice": {"voice": "am_puck", "speed": 1, "pronunciations": {"SQL": "sequel"}}}
```

- `platforms`: `youtube` renders 16:9, `linkedin` renders 4:5.
- `duration`: `targetSeconds` (checked to within 25%), or explicit `minSeconds` / `maxSeconds`.
- `voice.voice`: an English Kokoro voice. `"engine": "none"` makes a captions-only video for other languages.

## episode.json

```json
{"episode": "my-id", "take": "v1",
 "style": {"colors": {"blue": "#3b82f6"}, "typography": {"heading": "Georgia, serif"}},
 "scenes": [{"id": "intro", "template": "story", "badge": "Not to scale", "say": ["One or two sentences."], "props": {"beats": []}}]}
```

`episode` must match the folder name. `style` is optional (keys as in `config/studio.json`). Colour names used below: `blue cyan green amber violet red`.

### Moments

`at` says when something happens: a phrase that appears in this scene's narration (`"the Sun"`), or `[line, fraction]` (`[0, 0.5]` is halfway through the first line).

### Template `story`: `props.beats`

Each beat: `{"at": moment, "heading": "Short **highlighted** text", "view": …}` plus:

| view | fields | use for |
| --- | --- | --- |
| `headline` | `big`, `sub?`, `small?: {at, text}` | one big statement or number |
| `tree` | `rows: [{depth, label, detail?, accent?}]` (up to 8), `note?: {at, text}` | lists, rankings, hierarchies |
| `compare` | `sides: [{at?, label, accent, points: []}]` (2) | contrasts |
| `map` | `nodes: [{id, label, detail?, accent?}]` (2–3), `messages?: [{at, from, to, label}]`, `banner?: {at, text}` | flows and relationships |
| `app` | `size: {width, height}`, `shots: [{file, width, height, at?}]`, `camera?: [{at, box?}]`, `rings?: [{at, until?, box, label?}]`, `stamp?` | your pictures or screenshots, with zoom and highlights |
| `media` | `layers: [{file, width, height, kind?, fit?, box?, crop?, at?, until?, startAt?}]`, `camera?: [{at, box?}]` | your own pictures and clips composed on one stage, with camera moves |
| `code` | `code: {file, code, steps?: [{at, lines}]}`, `note?` | code walkthroughs |
| `transform` | see `src/story/types.ts` | a value changed by a function |
| `video` | `file`, `width`, `height`, `startAt` | a recording |

`file` is relative to the workspace media cache: `episodes/<id>/assets/picture.svg`. A `box` is `{x, y, w, h}` as fractions of the picture.

`media` layers: `box` places a layer on the stage and `crop` picks part of the source (both fractions); `fit` is `contain` (default) or `cover`; videos (`.mp4`, `.mov`, `.webm`, or `kind: "video"`) play muted from `startAt` seconds. `camera` boxes are fractions of the stage, so the camera zooms and pans between them. Every file needs a record in `assets/provenance.json`: `{"files": {"assets/x.jpg": {"title", "author", "source", "license", "origin": "original|redistributable|supplied|generated"}}}`. `npm run validate` checks the file, its size, the boxes and the record. The record states a claim; it does not verify it. The first `camera` entry is the opening framing (its `at` is ignored); later entries move to their box when their moment arrives. In portrait, `portraitCamera` replaces `camera`, and a layer's `portrait: {box?, crop?}` replaces its `box` and `crop`.

Sound: videos are always muted and their audio never reaches the video. See [ENGINE_CONTRACT.md](ENGINE_CONTRACT.md) section 7 to use sound from a clip.

Use the scene's `badge` (e.g. "Schematic, not to scale") to mark diagrams and staged visuals.

### Other templates

- `closing`: `{headline, takeaway, next?}`
- `finale`: `{tell, act, button, done, series, turn: moment, press: moment}`
- `compare`: `{title, sides: [{label, accent, points}]}`
- `code`: `{title, file, code, steps: [{at: fraction, lines, note}]}`
- `architecture`: `{title, nodes: [{label, detail, accent}], messages: []}`
- `hook`, `exchange`, `appdemo`, `recording`: see the matching file in `src/templates/` (used for software tutorials; less tested).

Text in a box that does not fit stops the render with a "Layout check" message: shorten it.

## sources.json

```json
{"sources": [{"title": "…", "publisher": "…", "url": "https://…", "accessed": "2026-01-31", "claims": ["…"]}]}
```

## thumbnails.json

```json
{"shared": {"note": "In 60 seconds"}, "designs": {"a": {"design": "title", "title": "Big words\non two lines", "subtitle": "…"}}}
```

`big-name` and `before-after` also take a `shot: {file, width, height, from, to}`.

## publish/*.md

`youtube.md` uses `## Title`, `## Description`, `## Tags`, `## Pinned comment`. `linkedin.md` uses `## Post`, `## First comment`.

## Pictures

Draw SVG files large and simple: text at least 1/30 of the width, shapes that survive a 4:5 frame (a squarish picture fits both formats). Use background `#10162a` to match the card. Check the frames.
