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
