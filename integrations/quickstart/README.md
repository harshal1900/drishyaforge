# Text-only quick start

A small example project: one vertical video made of titles and text, with no media files, voice or API key. These steps have not been run end to end; rendering needs the engine's renderer to be installed (`capabilities` reports `modules.render`).

Set up the engine first ([integration guide](../../docs/INTEGRATE.md)), copy this folder anywhere outside the engine folder, then from inside the copy:

```bash
export DRISHYAFORGE_HOME=/path/to/drishyaforge
export DRISHYAFORGE_WORKSPACE="$PWD/video-workspace"
forge() { node "$DRISHYAFORGE_HOME/engine/cli.mjs" "$@"; }

forge capabilities
forge create "Quickstart" "$PWD/brief.json"      # note the "id" it prints
forge propose <id> "$PWD/ops/01-create-scenes.json"
forge apply <id> "$PWD/ops/01-create-scenes.json" 1
forge render <id> preview vertical               # returns a job id at once
forge job <id> <jobId>                            # repeat until state is done
```

The finished file is in `video-workspace/projects/<id>/exports/<jobId>/`. A person watches and listens to it. To change the hook:

```bash
forge apply <id> "$PWD/ops/02-revise-hook.json" 2
forge render <id> preview vertical
```

Only after you are happy with that preview, in your own terminal (an agent's shell is refused):

```bash
# in a new terminal, repeat the two exports and the forge line above first
forge approve <id> preview "Your Name"
forge render <id> final vertical
```

`forge` above is a shell function for this terminal. An agent with the MCP server connected does the same with the tools `project_create`, `edit_propose`, `edit_apply`, `render_start` and `job_status` ([MCP guide](../../docs/MCP.md)).
