# Shared agent instructions

Version `0.1.0-alpha.1`. `AGENTS.md` is the canonical project instruction; `CLAUDE.md` contains `@AGENTS.md` for agents that read it. `SKILL.md` and `references/` are byte-for-byte copies of `skills/drishyaforge/` so any coding agent can use the same contract.

Install: copy `AGENTS.md` (and `CLAUDE.md` if applicable) into your video project and copy or link `SKILL.md` plus `references/` to the skill directory your agent scans. Upgrade: replace the copies from a newer repository version. Uninstall: delete the copied files from your video project; this never removes your engine checkout or workspace.

Validate: `node integrations/tooling/validate-packages.mjs` checks parity with `skills/drishyaforge/`.
