# Compatibility with the agent-optimization work

Based only on that worktree's handover note; its files were not read, edited or merged.

1. **File name clash:** it adds `docs/BENCHMARK.md`. This branch's report is therefore `docs/LONGFORM_BENCHMARK.md`.
2. **Its changes are uncommitted and partly untracked.** Its branch head equals `main`, so merging the branch would bring nothing.
3. **Instructions must be reconciled by hand** with the newer publishing and creative work, keeping the shared import in `CLAUDE.md`.
4. **Hooks are opt-in** and need the private commit identity and co-author policy set up again in the destination, without shared Git settings.
5. **Before integrating:** run `npm test` (it adds `test/guard.test.mjs`) and check its skills and hooks interactively; live discovery and rendering are unverified.
6. Its note says to skip dedicated benchmarking. That concerns its own efficiency claims; this branch's render benchmarks were requested separately.

Overlapping file edits cannot be ruled out without reading its changes.
