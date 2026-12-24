# DrishyaForge

<picture><source media="(prefers-color-scheme: dark)" srcset="assets/svg/drishyaforge-horizontal-light-purple.svg"><img alt="DrishyaForge" src="assets/svg/drishyaforge-horizontal-purple.svg" width="360"></picture>

**Any idea. Any agent. Any story.**

An open-source, local-first engine for creating videos from a brief and editing existing video footage with AI assistance. Use your preferred coding agent, connect the engine through MCP, or integrate it into your own application. Your footage and projects stay in your workspace, and you decide when a video is ready.

[Project website and demonstrations](https://harshal1900.github.io/drishyaforge/) · [Architecture](docs/ARCHITECTURE.md) · [Development status](docs/STATUS.md) · [Acceptance guide](docs/ACCEPTANCE.md)

> **Alpha — v0.1.0-alpha.** The current project engine is checked by type checks, unit tests with stand-ins and an install test; no video from it has been accepted end to end. Historical demos and compatibility results refer to earlier commits. The new renderer, media providers and MCP client integrations have not been validated in real production. Do not use this software for untrusted public uploads or assume it is a production SaaS.

## What you can build

| Use case | Engine capabilities |
| --- | --- |
| Educational explainer | Script, diagrams, animated titles and captions |
| Technical tutorial | Real screen recordings and screenshots, highlights and walkthroughs |
| Product demo or marketing ad | Product footage, brand identity, hero shots, calls to action |
| Cinematic commercial | Establishing shots, source clips, color treatments, movement and transitions |
| Character story | Reusable drawn characters, poses, expressions and dialogue |
| Presentation or documentary | Slides, photographs, footage and narration |
| Creator or talking-head edit | Preserve original speech, trim and split clips, add inserts, captions and picture-in-picture |

The engine includes eight starting templates, a versioned scene and track model, non-destructive editing, audio gain and ducking, transitions, job progress and cancellation, and selected-format exports. It supports landscape (16:9), portrait (4:5), vertical (9:16) and square (1:1). See the [completion matrix](docs/ENGINE_COMPLETION_MATRIX.md) for what is implemented, what it depends on and what has been accepted.

It is powered by Remotion and FFmpeg. A language model can plan a video or propose edits; it does not replace the renderer. External media generation, expressive speech, transcription and stock discovery are optional provider integrations, subject to configuration, rights, consent and cost limits.

## 1. Install once

**Requirements:** Node.js 22.18+, Git, at least 3 GB free disk space and 8 GB RAM recommended. macOS, Linux and Windows are intended platforms; see the [historical compatibility results](docs/COMPATIBILITY.md).

Run in Terminal (macOS/Linux) or adapt paths and environment variables for Windows:

```bash
git clone https://github.com/harshal1900/drishyaforge.git
cd drishyaforge
npm run doctor
npm run setup -- --no-voice
npm run doctor
npm run df -- capabilities
```

The first doctor command may report missing dependencies; setup installs the engine and its headless browser locally. `npm run setup -- --help` lists the variants: `--light` (dependencies only, enough to plan and edit), `--mcp`, `--capture`, `--dry-run`. `npm run doctor -- --json` prints the readiness report as data. Allow roughly 1.5 GB for the full setup, plus your media and render outputs. No global engine install or AI API key is required.

**Why start without the voice add-on?** Its libraries are overridden to patched versions: `npm audit` is clean and it installs and imports, but speech produced with them has not been checked. Start with captions or your own recorded voice. See [VA-001](docs/VA-001.md) and [Security](SECURITY.md). With the add-on, the full setup command is `npm run setup` (the local Kokoro voice model downloads about 330 MB on first use).

Optional screen/browser capture: `npm run setup -- --no-voice --capture`. Optional add-ons are kept in your workspace, so upgrades keep them; [clean and reproducible installation](docs/INSTALL.md) lists them and what is pinned.

### Or install it as a package

To use the engine from another project without a checkout, install it from a Git URL or a tarball (`npm pack` in a checkout makes one):

```bash
npm install git+https://github.com/harshal1900/drishyaforge.git
npx drishyaforge setup --no-voice
npx drishyaforge doctor
```

Setup, updates and the dependency override differ from a checkout; read [the package notes](docs/INTEGRATE.md#the-package). The package is not on the npm registry.

## 2. Choose how to use DrishyaForge

| I want to… | Entry point | Separate model API key? |
| --- | --- | --- |
| Ask my existing coding agent to create or edit a video | Open this repo in my agent | No — the agent uses its own account |
| Add video capabilities to another project | Agent skill / AGENTS.md | No, when the agent plans the work |
| Connect AI agents as tools | MCP | No by default |
| Plan video edits without a coding agent | CLI with offline planner or configured model | Optional |
| Build my own editor or application | REST API / Node SDK | Optional |

### Option A — Use your coding agent directly

Open the cloned folder in Claude Code, OpenAI Codex or another coding agent that can read project files and run commands. The repo includes [AGENTS.md](AGENTS.md), [CLAUDE.md](CLAUDE.md) and a [DrishyaForge skill](skills/drishyaforge/SKILL.md).

Try one of these prompts:

**Create an explainer**

> Create a 30-second vertical educational video explaining how a web request works. Use captions and diagrams, no synthetic narration. Show me the storyboard first. Render only the selected format and stop for my review before final export.

**Edit my own recording**

> Use DrishyaForge to edit my talking-head video at /path/to/my-video.mp4. Preserve my original recordings and speech. Propose removal of long pauses, add readable captions and relevant inserts using my approved assets. Make one 9:16 preview and wait for my feedback.

**Make a cinematic advertisement**

> Create a 15-second product commercial using my supplied product photos and footage. Use a brand ending, close-ups, motion and a call to action. Ask if essential shots are missing. Do not invent product facts or download assets without my permission.

**Revise a scene**

> Replace the introduction with a shorter hook, increase the caption size and preserve all other scenes. Show a proposed edit before applying it.

Ask the agent to read [the project skill](skills/drishyaforge/SKILL.md) and follow the preview/revision workflow. For the original episode-based content workflow, see [Production](workflow/PRODUCTION.md). Agent integrations other than the historical Claude Code workflow still need independent acceptance.

### Option B — Use DrishyaForge inside your own project

Install the engine once, outside your own source repository. In the terminal for your project:

```bash
export DRISHYAFORGE_HOME="/absolute/path/to/drishyaforge"
export DRISHYAFORGE_WORKSPACE="$PWD/video-workspace"
mkdir -p "$DRISHYAFORGE_WORKSPACE"

node "$DRISHYAFORGE_HOME/engine/cli.mjs" capabilities
```

Add `video-workspace/` to your project's `.gitignore`. Copy or merge the [example AGENTS.md](integrations/quickstart/AGENTS.md) instructions into your project's agent instructions. For Claude Code, you can also copy the skill folder into your project's `.claude/skills/drishyaforge/`; use the relevant skill location for other agents. Leave the engine itself in its own checkout.

Then ask the agent to create a video from the project README, documentation, slides, code demonstration or your own clips. No need to copy the engine or use a separate model API key if your coding agent is already doing the planning.

More: [Integration guide](docs/INTEGRATE.md) · [Text-only quickstart](integrations/quickstart/README.md).

### Option C — Connect an MCP-compatible AI client

Install the MCP dependencies once from the engine directory:

```bash
npm ci --ignore-scripts --prefix mcp
```

For Claude Code, merge the following into your project's `.mcp.json`. Replace all paths with real absolute paths; create the workspace and footage directory if necessary. Use only intended media import roots.

```json
{
  "mcpServers": {
    "drishyaforge": {
      "command": "node",
      "args": ["/absolute/path/to/drishyaforge/mcp/server.mjs"],
      "env": {
        "DRISHYAFORGE_WORKSPACE": "/absolute/path/to/video-workspace",
        "DRISHYAFORGE_IMPORT_ROOTS": "/absolute/path/to/my-project/footage"
      }
    }
  }
}
```

Restart or reconnect your client as required. Ask it: "Call DrishyaForge capabilities and tell me which editing and rendering tools are available; do not render anything yet."

Other clients: [Claude Desktop](integrations/mcp/claude-desktop.json) · [Codex](integrations/mcp/codex-config.toml) · [Gemini CLI](integrations/mcp/gemini-settings.json).

MCP runs over local standard input/output, not a public network port. It exposes project management, asset import, planning and edit operations, render jobs, history and exports. There is deliberately no approval tool. The person approves the preview in a terminal or application.

These client configurations ship as examples and have not been tested on the current revision. See [MCP setup and tool reference](docs/MCP.md).

## 3. Optional: use your own AI model without a coding-agent subscription

The engine has a deterministic offline planner for common English instructions. It needs no API key, but is limited to supported rules and script-based storyboards.

For more flexible planning configure a model. A model proposes structured edits; it never applies them itself.

### OpenRouter example (optional)

Choose an available JSON-capable model, verify current prices and decide on your maximum spend before enabling remote calls. In the engine terminal, set the following; replace the model placeholder. The sample price ceilings are user-selected limits in USD per million tokens, not actual provider prices.

```bash
export DRISHYAFORGE_BRAIN_PROVIDER=openrouter
export DRISHYAFORGE_BRAIN_MODEL="replace-with-your-chosen-model-id"
read -rs OPENROUTER_API_KEY
export OPENROUTER_API_KEY
printf '\n'
export DRISHYAFORGE_BRAIN_CONSENT=send-project-text
export DRISHYAFORGE_BRAIN_MAX_PRICE_PROMPT=1
export DRISHYAFORGE_BRAIN_MAX_PRICE_COMPLETION=3
export DRISHYAFORGE_BRAIN_MAX_COST_USD=0.05
export DRISHYAFORGE_BRAIN_MAX_DAY_USD=0.25
```

The `read` command waits for you to enter the key without echoing it. Never write a key into source code, model configuration, a prompt or a committed file. If you prefer, provide it through your normal secret-management method.

First create a project, note its ID, then replace `PROJECT_ID` in the following commands:

```bash
npm run df -- create "My first video"
npm run df -- route PROJECT_ID "Create a short educational storyboard"
```

`route` explains model selection without a model call. When you are ready to allow a configured provider to receive project text and incur charges:

```bash
npm run df -- plan PROJECT_ID "Create a short educational storyboard"
```

Missing configuration, consent or acceptable model pricing causes offline fallback. A coding agent connected through MCP does not need this optional backend to use the engine. Remote plan requests can contain script, brief, scene text and other project metadata; review privacy settings first.

### Local model (optional)

Start your preferred OpenAI-compatible local model server separately and make sure the model is installed. Replace the model ID with one served on your machine; the example URL assumes the server exposes the OpenAI-style API on port 11434.

```bash
export DRISHYAFORGE_BRAIN_PROVIDER=local
export DRISHYAFORGE_BRAIN_BASE_URL=http://127.0.0.1:11434/v1
export DRISHYAFORGE_BRAIN_MODEL="your-local-model-id"
```

These are separate configurations. Ensure a previously set `DRISHYAFORGE_BRAIN_CONFIG` is unset if using the single-model settings. Avoid large local models on low-memory hardware.

### Multiple models and cost-aware routing

Copy [config/brain.example.json](config/brain.example.json) to a private location, replace its example model IDs/prices with actual ones, and configure your desired quality floors and budget:

```bash
export DRISHYAFORGE_BRAIN_CONFIG="/absolute/path/to/my-models.json"
npm run df -- models
npm run df -- route PROJECT_ID "Make the introduction more cinematic"
```

The router selects from configured models using capability, quality tier, cost, latency, reliability, context and budget. Configured quality scores are not proven quality measurements. The provider calls and cost estimates need validation; the model router does not discover and select every model automatically.

See [AI brain configuration, consent, routing and budgets](docs/AI_BRAIN.md). For licensed stock, optional speech, transcription, music and image/video provider integrations, read [Outside providers](docs/PROVIDERS.md). These are opt-in, separately configured and not yet tested with live providers.

## 4. Create and export a video with the command line

Follow the [text-only quickstart](integrations/quickstart/README.md) for a minimal example without an AI key or audio synthesis.

The project workflow is the same through CLI, MCP and REST:

1. Discover capabilities, then create a project with a brief and selected format.
2. Import authorized assets if needed. Use a template or ask for a plan.
3. Review the proposed operations and apply them against the revision you read.
4. Render a preview and wait for the job to finish.
5. Watch and listen. Make targeted revisions until satisfied.
6. Approve the preview yourself, then request a final export of the selected format(s).

Useful CLI commands:

```bash
npm run df -- capabilities
npm run df -- templates
npm run df -- list
npm run df -- get PROJECT_ID
npm run df -- jobs PROJECT_ID
```

The complete CLI help is available via `npm run df`. For the older episode workflow, the bundled solar-system example can be rendered using `npm run video -- examples/solar-system` after its required dependencies (including voice if needed) are ready; follow the current [acceptance guide](docs/ACCEPTANCE.md).

### Output locations

The [workspace](docs/WORKSPACE.md) defaults to the ignored `workspace/` directory. Set `DRISHYAFORGE_WORKSPACE` to a different absolute folder if desired.

| Workflow | Output |
| --- | --- |
| Project engine | `<workspace>/projects/<id>/exports/<jobId>/` |
| Original episode pipeline | `<workspace>/outputs/<episode-id>/` |

Depending on the brief and export options, outputs include MP4, captions (SRT/VTT), poster, transcript, credits, manifest and optional audio stems. Keep originals, project files and outputs outside tracked engine source. Nothing is automatically published.

## 5. Build your own application

Start the loopback REST server from the engine:

```bash
npm run api
```

Base URL: `http://127.0.0.1:4317/api/v1`. No customer-facing UI is included in this repository. Follow the [REST API guide](docs/REST_API.md) for session cookie, CSRF protection, versioned project endpoints and render jobs. Do not expose local mode to the internet.

A small JavaScript client for that API is in [api/client.mjs](api/client.mjs) (`drishyaforge/client`).

For Node applications, link the engine with `npm install --ignore-scripts /absolute/path/to/drishyaforge` after setting it up, then use the programmatic API:

```js
import { createEngine } from 'drishyaforge';

const engine = createEngine({ dir: '/absolute/path/to/projects' });
const project = engine.createProject({
  name: 'Launch teaser',
  brief: { formats: ['vertical'], narration: { mode: 'none' } }
});
console.log(project.id);
```

See [the schema and module contracts](docs/ARCHITECTURE.md). The package is `private` and not on the npm registry; [the package notes](docs/INTEGRATE.md#the-package) cover a linked checkout, a tarball and a Git URL.

## Current limitations and validation

- Checks so far are type checks, unit tests with stand-ins, and an install test that packs the engine and compiles its compositions. No acceptance run, render, playback review or real provider call has happened on the current code. What is connected, and what is only partly built, is listed per requirement in the [completion matrix](docs/ENGINE_COMPLETION_MATRIX.md).
- Stock adapters and external generation providers are implemented in source; the engine cannot guarantee photorealistic footage, correct licenses or natural voices. Use your own footage or verified assets first. Local narration cannot reliably perform the full emotional range.
- Transcription and forced alignment need a provider or local tools you install; audio cleanup and other FFmpeg operations require runtime verification. Long-form cache performance, portrait caption readability and real creative quality need testing.
- No malware scanner is bundled (ClamAV is used only if you install and switch it on). Do not publish the local API or use it for untrusted public uploads.
- The optional TTS dependency gate is still open until synthesis is verified ([VA-001](docs/VA-001.md)).
- Optional local tools and add-ons extend the engine: [subject detection, script fonts and composition](docs/VISUAL_COMPOSITION.md), [PDF, capture, transcripts and stabilisation](docs/MEDIA_INTAKE.md), [voices and lip-sync](docs/VOICE.md), [generated video](docs/VIDEO_GENERATION.md) and [source search](docs/RESEARCH_DISCOVERY.md). None has been run on real media or services; detection models are small and miss things; there is no Hindi Piper voice cleared for commercial use.
- A final render is refused for text in a script with no bundled or project font, and for requested sound clean-up that no available FFmpeg can do.
- Storage quotas apply by default only to engines serving remote clients; a writer can pass its quota by what it writes in a quarter second before it is stopped ([limits](docs/MCP.md#render-and-storage-limits)).
- The project format and interfaces are alpha and can change. Review every preview, rights record, source claim and cost estimate before publishing or spending.

Cloud environments for a later acceptance run (Codespaces, Colab, Kaggle, a manual GitHub workflow) are described in [cloud acceptance](docs/CLOUD_ACCEPTANCE.md); none has been run.

For maintainers: [Development status](docs/STATUS.md) · [Requirements](docs/REQUIREMENTS.md) · [Acceptance guide](docs/ACCEPTANCE.md) · [Compatibility](docs/COMPATIBILITY.md).

## Troubleshooting

| Problem | Try |
| --- | --- |
| Setup or missing dependencies | `npm run doctor` |
| MCP tool unavailable | Check its isolated dependencies, absolute paths and client config; call capabilities |
| Model fell back offline | Verify model ID, provider settings, consent, price ceilings and budget |
| Voice unavailable | Use captions or recorded voice; check VA-001 before installing the optional local TTS add-on |
| A render was killed, or storage is full | `npm run df -- recover PROJECT_ID` removes what stopped jobs left; `--cache` also drops what can be remade |
| A file was refused at import | `npm run df -- quarantine PROJECT_ID` lists it; only you can delete or release it |
| Render is slow | Start with one short preview and one format; avoid concurrent rendering on older computers |
| Layout or captions overlap | Request a targeted scene edit, shorten text and review the next preview |

## Licensing and contributions

DrishyaForge's own code is [MIT licensed](LICENSE). Its dependencies, including [Remotion](https://www.remotion.dev/docs/license), have their own terms. Review current commercial eligibility, automation licensing and third-party components before deploying a commercial application. The optional voice add-on includes GPL components; external API plans and individual asset licenses may impose separate costs and restrictions. See [Third-party notices](THIRD_PARTY_NOTICES.md) and the [licence inventory](docs/LICENSE_INVENTORY.md).

[Security](SECURITY.md) · [Contributing](CONTRIBUTING.md) · [Changelog](CHANGELOG.md)
