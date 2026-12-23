# DrishyaForge

<picture><source media="(prefers-color-scheme: dark)" srcset="assets/svg/drishyaforge-horizontal-light-purple.svg"><img alt="DrishyaForge" src="assets/svg/drishyaforge-horizontal-purple.svg" width="360"></picture>

**Any idea. Any agent. Any story.**

Open this folder with a coding agent and ask:

> Create a one-minute educational video explaining the solar system.

The agent researches the topic, writes the script, builds the visuals, records a local AI voice, renders the video with subtitles, checks it, and drafts your YouTube and LinkedIn text. Nothing is published for you.

Status: **alpha** (v0.1.0-alpha). Website: <https://harshal1900.github.io/drishyaforge/>

## What you need

- A computer with about 3 GB free space and 8 GB of memory or more
- [Node.js](https://nodejs.org) 22.18 or newer, and Git
- A coding agent: Claude Code, OpenAI Codex or Google Antigravity (each has its own account and pricing)

DrishyaForge itself uses no paid service or API key. See [licensing](#licensing): **companies with more than 3 people need a paid Remotion licence.**

## Install

```bash
git clone https://github.com/harshal1900/drishyaforge.git
```

```bash
cd drishyaforge
```

```bash
npm run setup
```

This downloads about 1.5 GB into the folder (packages, a headless browser, and on the first video a 330 MB voice model). Or open the folder in your agent and ask it to set things up.

Try the bundled example, no agent needed:

```bash
npm run video -- examples/solar-system
```

## Agents, the API and editing your own footage

New: a project engine that edits your clips and recordings, with a command line, an MCP server and a REST API over the same files. It has unit tests with mocks but **has not been used to render a real video**.

```bash
npm run api
```

That starts the API on this computer only. It has no web page; a visual studio is not part of this repository.

See [the REST API](docs/REST_API.md), [architecture](docs/ARCHITECTURE.md), [using it from another project](docs/INTEGRATE.md), [MCP](docs/MCP.md), [the planner and models](docs/AI_BRAIN.md) and [what works and what does not](docs/STATUS.md).

## Ask for things in plain words

- "Create a three-minute video about how vaccines work, for teenagers."
- "Create a tutorial based on this URL: …"
- "Suggest five topics based on my published video history."
- "Continue my episode about rainbows."
- "Prepare the YouTube and LinkedIn publication package."

The agent pauses twice for your approval: the storyboard, and the finished video. [The full workflow](workflow/PRODUCTION.md).

## What you get

```
workspace/
  episodes/<your-video>/     script, sources, publish/youtube.md and linkedin.md
  outputs/<your-video>/
    <name>-landscape.mp4     16:9, YouTube
    <name>-portrait.mp4      4:5, LinkedIn
    <name>-*.srt             subtitles
    thumbnails/*.png
```

Your videos, topic history and preferences stay on your computer in the [workspace](docs/WORKSPACE.md), which Git ignores.

## Configure

| Where | What |
| --- | --- |
| `workspace/episodes/<id>/project.json` | subject, audience, language, length, platforms, voice, pronunciations |
| `workspace/episodes/<id>/episode.json` → `style` | colours and fonts for one video |
| `config/studio.json` | default look, formats, timing, music volume |
| `config/voice.json` | default voice |

Details: [episode format](docs/EPISODE_FORMAT.md).

## Supported

The engine passes its example on macOS, Linux and Windows. The agent workflow has been tested with **Claude Code on macOS**. Codex and Antigravity follow the same instructions but have not been tried. Details and CI results: [compatibility](docs/COMPATIBILITY.md).

## Troubleshooting

| Problem | Try |
| --- | --- |
| Something is missing | `npm run doctor` |
| "Layout check … overflows" | Shorten the text in that box |
| "Narration … is out of date" | Run `npm run video` again |
| Voice download fails | Check your connection; delete `tts/models/` and retry |
| A word is mispronounced | Add it to `voice.pronunciations` in `project.json` |
| Rendering is slow | Normal on older computers. Render one format: add `portrait` or `landscape` |

## Known limitations

- Narration is English only. Other languages can be made as captions-only videos (not tested with every script).
- Visuals are built from templates and the agent's own drawings. There is no AI image or video generation.
- Automated checks do not judge facts, pronunciation or taste. Watch and listen before publishing.
- Sources are recorded and checked for completeness; whether they support a claim is the agent's and your responsibility.
- Publishing is manual. There is no analytics or scheduling.
- Duplicate detection compares words, so it misses synonyms; the agent should also read your history.
- The optional voice add-on carries upstream security advisories with no compatible fix; see [security](SECURITY.md).
- Alpha: the file format may change.

## Licensing

DrishyaForge's own code is [MIT](LICENSE). It builds on [Remotion](https://www.remotion.dev), which has [its own licence](https://github.com/remotion-dev/remotion/blob/main/LICENSE.md): free for individuals and organisations of up to 3 people and non-profits, paid for larger companies. A larger organisation building video editors, prompt-to-video products or embedding the Remotion Player needs "Remotion for Automators", listed on [Remotion's pricing page](https://www.remotion.dev/docs/license/pricing) on 2026-12-23 as $0.01 per render with a $100 per month minimum. Terms change: verify on remotion.pro before relying on this. The optional voice add-on includes GPL components. Read [third-party notices](THIRD_PARTY_NOTICES.md). You are responsible for the content you make.

[Security](SECURITY.md) · [Contributing](CONTRIBUTING.md) · [Changelog](CHANGELOG.md)
