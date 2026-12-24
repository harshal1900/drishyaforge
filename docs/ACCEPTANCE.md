# Acceptance guide (to be run later)

**None of these acceptance steps has been run on the current code.** Development so far is type checks and unit tests with stand-ins. No render, narration, browser session or provider call has happened. Treat every item as NOT RUN until you record a result. Acceptance is its own phase and starts only when the owner says so.

Run it on cloud resources ([cloud acceptance](CLOUD_ACCEPTANCE.md)), not on a development laptop. Use a fresh clone, never a working folder. Node 22.18 or newer.

```bash
git clone https://github.com/harshal1900/drishyaforge.git ~/df-acceptance
```

```bash
cd ~/df-acceptance
git rev-parse HEAD        # record it; every result belongs to this commit
git status --short        # must print nothing
```

## 1. Install and static checks

`npm run setup` downloads about 1.5 GB. Approve it before running.

```bash
npm run setup
npm ci --ignore-scripts --prefix mcp
npm run doctor
npm run typecheck
```

## 2. Tests

```bash
npm test
npm --prefix publishing test
npm --prefix publishing run demo
node --test capture/compare.test.mjs     # needs: npm --prefix capture ci, and Playwright Chromium
npm audit
npm audit --prefix mcp
npm audit --prefix tts
```

Expect mistakes in the tests as well as in the code once real media is involved. Record each failure; do not weaken an assertion to pass.

The voice add-on finding has its own steps: [VA-001.md](VA-001.md).

## 3. Existing episode workflow (regression)

```bash
npm run validate -- examples/solar-system
npm run video -- examples/solar-system
npm run thumbnails -- examples/solar-system
node scripts/acceptance-fixture.mjs acc
npm run video -- episodes/acc landscape
node scripts/preflight.mjs episodes/acc
npm run jobs
```

Two intended changes: music ducking now follows the video clock across music loops, and `scripts/chunks.mjs` renders every requested format and invalidates fewer scenes. Listen for the first; rebuild twice and edit one line for the second.

## 4. Project engine, API and agents

```bash
npm run api      # http://127.0.0.1:4317/api/v1
npm run df       # lists the commands
```

Journey to check over the API ([REST_API.md](REST_API.md)), then repeat with `npm run df` and through an MCP client ([MCP.md](MCP.md)); all three must show the same revisions and jobs:

1. Create a project, choose one format, upload your own clip, record its rights.
2. Start from a template or ask for a plan. Nothing changes until you apply it.
3. Paste a transcript, preview the suggested cuts, apply, undo.
4. Render a preview. Watch it. Cancel a second render midway.
5. Try a final render before approving: it must be refused. Approve, then render the final.
6. Edit one scene: the approval must no longer apply, and only that scene should be redrawn.
7. Download video, captions, poster, credits and manifest.

## 5. Deferred plan, in order

Before any of them: record the commit (`git rev-parse HEAD`), system, Node version and `npm run doctor -- --json`; agree the format, the inputs and a spending limit (zero unless stated). A person watches and listens to every result.

### 5.1 First: "The Second Draft of Morning"

An original 3-minute cinematic 2D story: two consistent adults and a narrator. Specification: [examples/second-draft/spec.json](../examples/second-draft/spec.json), landscape, local voices (`bm_george`, `af_bella`, `am_adam`; needs the voice add-on, so close [VA-001](VA-001.md) first or record narration yourself).

```bash
node scripts/spec-ops.mjs examples/second-draft/spec.json > ../second-draft-ops.json
npm run df -- create "Second Draft"          # note the project id
npm run df -- apply <id> ../second-draft-ops.json 1
npm run df -- render <id> preview landscape
npm run df -- jobs <id>                      # until done
npm run df -- approve <id> preview "<your name>"   # you, only after watching
npm run df -- render <id> final landscape
```

Evidence to keep: the job manifest and `qa.json`, `ffprobe` output, loudness (about -16 LUFS, peak at most -1 dBTP), captions, and a frame from each scene.

| Review | Must be true | Result |
| --- | --- | --- |
| People | The same faces, clothes, sizes and places across every shot | NOT RUN |
| Voices | Three distinct voices; delivery fits the emotion, or the limitation is noted | NOT RUN |
| Mouths | Mouth movement follows the speaking character; say whether it is approximate or aligned | NOT RUN |
| Story | A clear emotional arc; actions match the words | NOT RUN |
| Sound | Real ambience and action sounds, rights recorded; speech always intelligible | NOT RUN |
| Picture | No placeholder, clipped text or unsafe caption placement | NOT RUN |
| Revision | Changing one line redraws only that scene and ends the approval | NOT RUN |

### 5.2 Then

| Order | What | Inputs | Must show | Result |
| --- | --- | --- | --- | --- |
| 2 | Noise-cancellation explainer (scenario A below) | Your brief, sourced facts | Believable imagery, audible before and after, illustrations labelled | NOT RUN |
| 3 | Coding tutorial (B) | A real project of yours | Genuine terminal and editor output, readable on a phone | NOT RUN |
| 4 | Edit of your own voice footage (F) | 30 to 45 s you recorded | Source untouched, speech in sync, no cut inside a word | NOT RUN |
| 5 | Product and food commercials (G) | Your photos and clips | Product fidelity, rights, call to action | NOT RUN |
| 6 | Long form, 5 then 15 minutes (E) | A sourced script | Continuity, resume, one-scene rebuild, time and memory | NOT RUN |
| 7 | Cloud: Codespaces, Colab, Kaggle, manual workflow | [Cloud acceptance](CLOUD_ACCEPTANCE.md) | Setup from a clean environment, one preview, download | NOT RUN |
| 8 | Plugin install and use in each client you care about | [Installation](PLUGIN_INSTALLATION.md) | Install, call capabilities, make one edit, uninstall | NOT RUN |
| 9 | Rights, cost, security and cancellation (H, J to M) | Test tenants, low limits | Refusals happen, spending matches the provider, cancel and retry work | NOT RUN |

### 5.3 Behaviour added in the final cycle

| What | Must show | Result |
| --- | --- | --- |
| Render from an installed package (tarball or Git URL, [INTEGRATE.md](INTEGRATE.md#the-package)) | A preview renders; the browser and models survive an upgrade | NOT RUN |
| Kill a render and a derivation midway, on Windows and Linux too | `df recover` removes only their leftovers; a retry finishes | NOT RUN |
| Fill a small quota with two renders at once | One is refused or stopped; usage returns afterwards | NOT RUN |
| Quarantine with a real scanner | Refused file listed and inspected; release only after a clean scan; purge works | NOT RUN |
| Converted legacy episode with recorded voices | Captions match the speech phrase by phrase, in the video and the SRT | NOT RUN |
| Hosted API and remote MCP with a customer account | No provider cost or USD amount in any answer, error or download | NOT RUN |

## 6. Creative scenarios

Each needs a person to watch and listen. Use your own or rights-cleared material. Do not reuse the reference restaurant or creator footage. Standards: [CREATIVE_STANDARDS.md](CREATIVE_STANDARDS.md).

| Id | Scenario | Must show | Result |
| --- | --- | --- | --- |
| A | Noise-cancelling explainer, 60 to 75 s | Fix the rejected version's defects: believable imagery, an emotional arc, audible train noise, the same music before and after the illustrated reduction, natural narration; label illustrations | NOT RUN |
| B | Technical tutorial, about 90 s | A real failing then passing test, genuine terminal and editor output, readable on a phone | NOT RUN |
| C | "A Robot's First Joke", 45 to 60 s, 9:16 | Consistent characters, distinct voices, comic timing, ducking | NOT RUN |
| D | Mock publishing | Version-bound approval, cancel, no duplicates; nothing real is published | NOT RUN |
| E | Long form, about 5 then 15 minutes | Continuity, resume, one-scene rebuild, measured time and memory | NOT RUN |
| E2 | Same 30 s metal-versus-wood spoon brief in separate Claude and Codex sessions | Compare contracts and outputs | NOT RUN |
| F | Edit of your own 30 to 45 s talking-head and screen recording | Source untouched, speech in sync, no cut inside a word, inserts, picture-in-picture, targeted revision | NOT RUN |
| G | One product or food ad from your photos or clips | Product fidelity, hero shots, motion, tagline and call to action, rights | NOT RUN |
| H | API and hosted mode | Cancel and retry, tenant isolation, private downloads, entitlement refusals; live model providers only with your say-so and a cost limit | NOT RUN |
| I | Editing controls | Render scale, rotation, sound fades, mute and caption size in every format; check the picture and listen | NOT RUN |

| J | Stock search, one download, one voice line, one picture, with your own keys and a cost limit | Estimate shown first; refused without consent; spending record matches the provider's; licences recorded; request shapes accepted | NOT RUN |
| K | A video generation job | Polling stops; an abandoned or failed job is accounted for; the file imports once | NOT RUN |
| L | Hosted-style render (`DRISHYAFORGE_BILLING_REQUIRED=yes`) with a test hook | Without `mediaConsent`, or with `maxMediaUsd` below the estimate, only the local voice reads and nothing is reserved; with both, reserve then reconcile | NOT RUN |
| M | Rights correction | `PATCH` on an asset makes a new revision, ends the old approval and keeps the provider's terms | NOT RUN |

Run J and K only after you decide to spend; set `DRISHYAFORGE_MEDIA_MAX_COST_USD` and `DRISHYAFORGE_MEDIA_BUDGET_USD` low first.

For each, record the commit, commands, `ffprobe` and loudness figures (target about -16 LUFS, peak at most -1 dBTP), representative frames, caption checks and your notes.

## 7. Earlier results

Results for older commits stay with those commits: see [INTEGRATION_CANDIDATE.md](INTEGRATION_CANDIDATE.md) and [COMPATIBILITY.md](COMPATIBILITY.md). They say nothing about this code.
