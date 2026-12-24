# The workspace

Everything you make lives in one ignored folder, never in the engine's tracked folders. By default it is `workspace/` inside this repository, which Git ignores.

| Folder | Holds |
| --- | --- |
| `episodes/<id>/` | an episode: `project.json`, `episode.json`, `sources.json`, `assets/` |
| `outputs/<id>/` | finished videos, subtitles, metadata, thumbnails and previews |
| `jobs/<job id>/job.json` | render job records (`npm run jobs`) |
| `history/`, `preferences/` | topic history and your preferences |
| `addons/<name>/` | optional add-ons ([installation](INSTALL.md#optional-add-ons)); kept when the engine is upgraded |
| `cache/public/` | narration, sounds and copied pictures the renderer reads; safe to delete |

## Putting it elsewhere

Set the environment variable `DRISHYAFORGE_WORKSPACE` to a folder outside the repository, or write `{"workspace": "/path/to/folder"}` in `drishyaforge.local.json` (also ignored). Inside the repository only `workspace/` is accepted, and a folder that contains the repository is refused.

Paths such as `episodes/<id>/…` and `outputs/<id>/…` given to the npm commands mean the workspace; any other path is used as typed. See `scripts/lib/workspace.mjs`.

An older checkout may have `episodes/`, `history/`, `preferences/` or `public/` in the repository root. These are no longer read; move their contents into the workspace (`npm run doctor` warns about them).
