# Visual composition: subjects, reframing, fonts and layout

## Subject detection (optional, on this computer)

Install once; a person types it. About 95 MB of runtime and 8.5 MB of models go to `<workspace>/addons/subject-detection/`.

```bash
node engine/cli.mjs detector install   # npm ci from addons/subject-detection, then the three models
node engine/cli.mjs detector           # what is installed; downloads nothing
```

Every model is checked against its recorded size and SHA-256 when fetched and again when loaded
(`engine/subjects/models.mjs` holds the sources, sizes and hashes). Detection sends nothing anywhere.

| Model | Finds | Licence | Size |
| --- | --- | --- | --- |
| YuNet 2023mar | faces | MIT | 232,589 bytes |
| YOLOX-Nano 0.1.1rc0 | people and the other 79 COCO classes | Apache-2.0 | 3,659,407 bytes |
| U^2-Net-p | the salient region, when the other two find nothing (a product, a dish) | Apache-2.0 | 4,574,861 bytes |

The licences are those their authors publish for code and weights. The training data sets (WIDER FACE, COCO, DUTS)
have their own terms; whether that matters for your use is your decision.

Use it:

| | CLI | REST | MCP |
| --- | --- | --- | --- |
| Look | `df subjects <project> <assetId> [from] [to]` | `POST projects/:id/subjects` | `subjects_detect` |
| Reframe | `df frame <project> plan.json` with `"detect": true` | `POST projects/:id/framing` | `framing_propose` |

`framing_propose` answers with operations to review and apply. A video layer gets a `focusTrack` (source seconds) that
every output shape follows with its own crop; small detector noise is held still and a change of shot moves at once.
An image layer gets a `focus` point. Supplying `subjects` uses your boxes as given; a `focus` set by hand for one
shape still wins in that shape. If nothing is found the call fails with `NOTHING_TO_DO` and changes nothing; if only
some samples have a subject, the answer says how many did not.

Refused for hosted REST and remote MCP callers. Vector (SVG) images are not looked at.

Limits: these are small models. Expect misses on small, dark or unusual subjects, and a salient region that is not
what you meant. Look at the preview.

## Cloud acceptance for detection

1. `df detector install` on a clean machine (Linux, macOS, Windows).
2. Run `df subjects` on real photographs and clips: a talking head, two people, a product, a dish, an empty room.
3. Apply `framing_propose` with `detect: true`, render landscape and portrait previews, and look at whether the subject
   stays in frame, whether the framing jitters and whether cuts between shots are clean.

## Fonts and scripts

All bundled fonts are Noto Sans under the SIL Open Font License 1.1, packaged by Fontsource as subset files.

| Scripts | Where | Installed size |
| --- | --- | --- |
| Latin, Greek, Cyrillic, Vietnamese, Devanagari, Gujarati, Arabic, Hebrew | dependencies of the engine | about 7 MB |
| Chinese (SC, TC), Japanese, Korean | optional add-on: `df fonts install` (a person types it); `df fonts` shows what is there | about 19 MB |

The add-on installs from `addons/fonts-cjk/package-lock.json` into `<workspace>/addons/fonts-cjk/`, so npm checks every
file against its recorded SHA-512 and an engine upgrade keeps it.

A render looks at every text that will be on screen, copies only the subset files it needs into the job, and the
composition waits for them before drawing. The person's `brand.font` comes first; the script faces come next (they hold
no basic Latin); Noto Sans is the last named fallback. The Chinese-character face follows `brief.language` (`zh`,
`zh-TW`, `ja`, `ko`), and kana or Hangul in the text otherwise.

A script that no installed face and no project font covers (for example Thai or Tamil, or Chinese without the add-on):
a preview renders and records a `FONT_MISSING` warning; a final render is refused with `FONT_MISSING`. A person who
wants this computer's own fonts anyway sets `DRISHYAFORGE_ALLOW_SYSTEM_FONTS=1`, and the result can differ between
machines. Emoji and punctuation are left to the system. The separate legacy `npm run video` pipeline does not load
these files; it uses the system's fonts.

Latin choices such as Arial or Georgia are still system fonts. The `noto` family is the same on every machine.

Cloud acceptance: render a preview and a final with Hindi, Gujarati, Arabic, Hebrew, Chinese (SC and TC), Japanese and
Korean captions and titles on a machine with no system fonts for them, and read the frames for missing glyphs, broken
conjuncts, joining, direction and line breaks.

## Measurement, wrapping and layout checks

In the picture, text is sized and broken into lines with widths measured by the browser in the loaded fonts
(`src/timeline/measure.ts`); captions are balanced over their two lines. Outside a browser the same rules use the font
files' own metrics with shaping (`engine/fonts/measure.mjs`, fontkit). There, system fonts cannot be read, so Noto
stands in for them and a line may differ slightly from the picture.

`layout_get` (CLI `df layout`, REST `GET projects/:id/layout`) answers for one moment, plus `everywhere`: the whole
video in that shape. Problem codes: `LAYERS_OVERLAP`, `SUBJECT_COVERED` and `CAPTION_COVERS_SUBJECT` (where subject
boxes are recorded on the layer beneath), `OUTSIDE_SAFE_AREA`, `COVERS_CAPTION`, `TEXT_OVERFLOWS`,
`CAPTION_TOO_LONG`; `missingFonts` lists scripts no installed font draws. A render records the same problems for its
shapes in the manifest's warnings. They are warnings: a person decides.

Cloud acceptance: compare `layout_get` with rendered frames for long captions in each script, uppercase captions, a
brand font and large titles, in all four shapes.

## Landscape and portrait, each composed

Without any boxes, every shape already has its own defaults, safe edges, caption strip, type sizes and crop.
`df compose <project> [format...]` (REST `POST projects/:id/compose`, MCP `compose_propose`) goes further and proposes
per-shape boxes (`layer.formats[shape].box`): a contained picture beside its words in a wide frame and above or below
them in a tall one; words over a full-frame picture placed where its recorded subject is not. Boxes set by hand stay
unless `replace` is given. The answer lists what the layout check still finds. It arranges words, cards, diagrams and
contained pictures; characters and full-frame pictures are not moved.

Cloud acceptance: render the composed landscape and portrait previews of one mixed project and judge both as designs.
