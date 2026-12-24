# Engineering the engine

Instructions for anyone changing DrishyaForge's source: Claude Code, Codex, OpenCode, other coding agents and people. Using the engine to make videos is covered by `AGENTS.md` and `skills/drishyaforge/SKILL.md`.

These rules do not depend on a particular model or tool. A later instruction from the person you are working for comes first.

## Start here

1. Read `DEVELOPMENT_HANDOFF.md`, from "Resume here".
2. Read `docs/ENGINE_COMPLETION_MATRIX.md` for what is open.
3. Run `git status`, `git log --oneline -15` and `git worktree list`. Do not discard changes you did not make.
4. Use Node 22.18 or newer. `npm ci` and `npm ci --ignore-scripts --prefix mcp` install what the checks need.

## Rules

- **One core.** CLI, REST, MCP and the SDK call the same engine. A new operation goes into `api/parity.mjs`, `skills/drishyaforge/SKILL.md` and the relevant interface docs, or has a written reason for its absence.
- **Human approval.** An agent never approves a preview or storyboard, releases quarantined files or edits approval records.
- **Private material stays out.** No credentials, customer data, pricing or billing logic, or anything from `workspace/`.
- **No spending without permission.** No paid services, provider credits or live provider calls.
- **Installed copies.** Engine code must not import `.ts` files statically; load them through `engine/ts.mjs`. A new runtime file must be covered by `files` in `package.json`, and an installed package must not write inside itself.
- **Optional add-ons.** A large or optional dependency gets `addons/<name>/` with a `package.json` and lockfile, is installed only when a person asks, into `<workspace>/addons/<name>/`, and is loaded through `engine/addons.mjs` (never a plain `import`). Models are pinned by address, size and SHA-256. Without it the feature is refused with a message saying what to install; record it in the [licence inventory](LICENSE_INVENTORY.md).
- **Three systems.** Code must work on Windows, macOS and Linux: use `path`, do not assume a shell, and do not rely on deleting or renaming open files.
- **Dependencies.** Add one only if it is needed and its licence allows commercial use. Record it in `THIRD_PARTY_NOTICES.md` and `docs/LICENSE_INVENTORY.md`.
- **Guards.** Do not edit or skip `.githooks/` or `tools/guard.mjs`. If a guard refuses a commit or push, say so and leave it to the owner.
- **Git.** Commit with the configured identity, without AI co-author or "generated with" lines. No force push. Push, merge and release only with the owner's permission.

## Checks

Run the tests affected by your change, naming the files:

```bash
node --test test/readiness.test.mjs test/package.test.mjs
```

```bash
npm run typecheck
```

For a change to packaging, imports or the file list, also run (it installs from the network):

```bash
node test/install-smoke.mjs
```

CI (`.github/workflows/ci.yml`) runs the whole suite on Windows, macOS and Ubuntu. `.github/workflows/acceptance.yml` renders media and is started only by the owner.

## What "done" means

Report three things separately; never let one stand for another.

| Question | Evidence |
| --- | --- |
| Is the source implemented? | A real entry point reaches it, and a test goes through that caller |
| Are external dependencies ready? | The tool, model or service is installed or configured, and was checked |
| Is it accepted at runtime? | Someone ran it on real media or services and looked at the result |

A schema, adapter or mock test alone is not an implementation. A fake of an external program must check the arguments it was given, not only answer them.

## Handing off

Commit after each coherent piece of work, not only at the end. Before stopping, or when a usage limit is near:

1. Commit what passes its checks. Leave unfinished work on its own branch, never half-merged.
2. Update the "Resume here" section of `DEVELOPMENT_HANDOFF.md`: the commit and branch, what was verified and how, what was not, open defects, running worktrees and the next steps in order.
3. Update the matrix rows you changed.

Write it for a reader who has none of your conversation.

## Parallel work

Give each worker its own git worktree and a set of files that no other worker edits. Have a second agent or person review merged changes. Remove a worktree only after its commits are in `main`, the push is confirmed, and it holds nothing uncommitted.
