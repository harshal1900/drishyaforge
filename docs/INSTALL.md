# A clean, reproducible installation

## From a checkout

```bash
git clone https://github.com/harshal1900/drishyaforge.git
cd drishyaforge
git checkout <tag or commit>          # pins the code and every lockfile
node -v                               # 22.18 or newer; .nvmrc names the line CI and the container use
npm run setup -- --no-voice           # engine from package-lock.json, and the headless browser
npm run doctor
```

`npm run setup -- --dry-run` prints every command first. `--light` installs only the engine, enough to plan and edit. An installed package uses `npx drishyaforge setup` and `npx drishyaforge doctor` ([package notes](INTEGRATE.md#the-package)).

## Optional add-ons

Each add-on has a committed manifest and lockfile in `addons/<name>/` and is installed with `npm ci` into `<workspace>/addons/<name>/`. That folder is outside the engine, so pulling, upgrading or reinstalling the engine keeps it. `DRISHYAFORGE_ADDONS` names another folder, for example one shared by several workspaces.

```bash
npm run setup -- --addon mcp          # only that add-on; works for every folder in addons/
npm run setup -- --mcp                # a full setup plus that add-on
npm run setup -- --help               # lists the add-ons
```

| Add-on | Holds | Also downloaded |
| --- | --- | --- |
| `tts` | local Kokoro voice ([VA-001](VA-001.md)) | the voice model, about 330 MB, on first use |
| `mcp` | MCP server libraries | nothing |
| `capture` | Playwright | its Chromium, into Playwright's per-user cache |

After an upgrade, `npm run doctor` says when an add-on is behind its new manifest; run its setup command again. An add-on installed the old way, inside `tts/`, `mcp/` or `capture/` (`npm ci --prefix mcp`), is still used while the workspace has none, and is lost when a package is upgraded.

To remove one, delete its folder in `<workspace>/addons/`.

## What is pinned, and what is not

| Pinned | How |
| --- | --- |
| JavaScript packages | lockfiles with checksums, installed with `npm ci` (`test/lockfiles.test.mjs`) |
| Headless browsers | by the locked Remotion and Playwright versions |
| Container base | Node image by version and digest ([Dockerfile](../integrations/cloud/Dockerfile)) |

Not pinned: Debian packages in the container come from the live repository; Node outside the container is whatever you installed; the voice model is fetched by name, not by revision; scanner signatures and any program or model you supply yourself (FFmpeg, whisper.cpp, aligners, Piper) are yours.
