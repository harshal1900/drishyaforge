# Integration tooling

Dependency-free Node.js scripts for validating and packaging DrishyaForge plugin manifests.

```bash
node integrations/tooling/validate-packages.mjs
node integrations/tooling/validate-packages.mjs --json
node integrations/tooling/package-plugins.mjs
node --test integrations/tooling/test-packages.test.mjs
```

- `validate-packages.mjs` exports `validate(base)` and checks version parity, all client manifests, `${user_config.*}` and `${PLUGIN_ROOT}` references, skill/launcher parity with canonical sources, cloud workflow/devcontainer/notebook presence, insecure non-loopback URLs and embedded credential patterns.
- `package-plugins.mjs` writes deterministic ZIP archives for each of the 6 packages plus `.claude-plugin/marketplace.json` into gitignored `integrations/dist/`, with `checksums.sha256` and `release-manifest.json`.
- `templates/launcher.mjs` is the canonical stdio launcher copied into client packages.

Packaging never publishes, uploads or contacts a network service. Archives in `integrations/dist/` are build outputs and must not be committed.
