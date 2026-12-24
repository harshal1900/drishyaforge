# Use DrishyaForge from your own project

One engine checkout serves any number of projects. Nothing is copied into them except, if you like, the small agent skill. No LLM API key is needed: your own coding agent does the thinking, and rendering is local.

Status: **new and not run end to end**. See the [quick start](../integrations/quickstart/README.md) for an example to try.

## 1. Install once

```bash
git clone <this repository> drishyaforge
cd drishyaforge
npm run doctor                          # then follow its setup advice (a download of about 1.5 GB)
npm run setup -- --addon mcp            # only for the MCP server; kept in your workspace
```

Node 22.18 or newer.

## 2. Point your project at it

Set `DRISHYAFORGE_HOME` (the checkout) and `DRISHYAFORGE_WORKSPACE` (a folder for this project's video work, outside the checkout; add it to your project's `.gitignore`).

- **Agent with MCP** (Claude Code, Claude Desktop, Gemini CLI, Codex and others): adapt a [connection example](../integrations/README.md).
- **Agent with a terminal**: it calls `node "$DRISHYAFORGE_HOME/engine/cli.mjs"`.
- **Over HTTP**: run `npm run api` and use the [REST API](REST_API.md).
- **Your own Node code**: import the package through a local link (`npm install --ignore-scripts /path/to/drishyaforge` creates one).

```js
import {createEngine} from 'drishyaforge';

const engine = createEngine({dir: '/path/to/projects'});
const project = engine.createProject({name: 'Launch teaser', brief: {formats: ['vertical']}});
engine.applyEdit(project.id, operations, {baseRevision: project.revision, author: 'agent'});
```

Input is validated against `schemaVersion` 1; results are plain JSON; failures are `EngineError` with a stable `code`. See [the document format](ARCHITECTURE.md).

## 3. Give your agent the instructions

Copy or link `skills/drishyaforge/` into the place your agent reads skills (Claude Code: `.claude/skills/drishyaforge/`). For other agents, add the [example instructions](../integrations/quickstart/AGENTS.md) to your `AGENTS.md`, and keep a `CLAUDE.md` that imports it with `@AGENTS.md`. Behaviour with any particular agent has not been verified.

## 4. Make and revise a video

Ask, for example: "Use DrishyaForge to make a 20 second vertical video from `notes.md`." The agent creates a project, shows its plan, renders a preview and waits. You watch and listen, approve it yourself, and ask for targeted changes by scene. Each change is a new revision and needs a new approval.

## Output and recovery

Exports are in `<workspace>/projects/<id>/exports/<jobId>/`. Sources are copied into the project and never altered. To resume, list projects and jobs; to undo, restore a revision. The optional [publishing add-on](../publishing/README.md) is mock only and does not take project exports.

## The package

The package is `private` and not published to any registry. Three ways to use it elsewhere:

- **A checkout (supported for everything):** `npm install --ignore-scripts /absolute/path/to/drishyaforge` links the folder.
- **A tarball:** `npm pack` makes one from the `files` list in `package.json` (source, profiles and docs only; no tests, media, models or your work). Install it with `npm install /path/to/drishyaforge-<version>.tgz`; dependencies come from the npm registry. `node test/install-smoke.mjs` packs, installs and uses it up to compiling the compositions (CI runs it on Linux, macOS, Windows and Node 22.18); a video has not been rendered from an installed copy.
- **A Git URL:** `npm install git+https://github.com/harshal1900/drishyaforge.git` (add `#<tag-or-sha>` to pin a reviewed commit). npm packs the same file list. Tried with a local Git URL on macOS; not yet from GitHub.

An installed copy adds the commands `drishyaforge` (CLI), `drishyaforge-api` (REST) and `drishyaforge-mcp` (MCP over stdio). The MCP server has its own dependencies: `npx drishyaforge setup --addon mcp`. Under `node_modules`:

- **Setup:** run `npx drishyaforge setup` (options: `npx drishyaforge setup --help`) and `npx drishyaforge doctor`. Where other documents say `npm run setup` or `npm run doctor`, use these. Optional add-ons are installed into `drishyaforge-workspace/addons/`, so upgrading the package keeps them ([installation](INSTALL.md#optional-add-ons)). Your work, the downloaded voice model (`drishyaforge-workspace/models/`, about 330 MB) and the render browser (your project's `node_modules/.remotion`) are kept outside the package; `DRISHYAFORGE_MODELS` names another folder for the model. A fresh `npm ci` of your project removes the browser, and it is downloaded again.
- **Overrides:** npm applies the engine's dependency override only in a checkout. Add `"overrides": {"semver@7.5.3": "7.8.6"}` to your own `package.json`, or `npm audit` reports moderate findings for a `semver` advisory through Remotion's packages.
- **Your work:** it is kept in `drishyaforge-workspace/` in the folder the command runs in, never in the package. `DRISHYAFORGE_WORKSPACE`, or `drishyaforge.local.json` in that folder, chooses another place.
- **TypeScript:** Node does not load TypeScript from `node_modules`, so the engine strips the types of its own `src/` as it loads it. Your own code can import `drishyaforge/timeline/*.ts` after `await import('drishyaforge/register')`; the `.tsx` compositions are for a bundler.
