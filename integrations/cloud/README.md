# Cloud acceptance infrastructure

Development-only acceptance environments, not commercial hosting. See [docs/CLOUD_ACCEPTANCE.md](../../docs/CLOUD_ACCEPTANCE.md) for the complete guide.

| File | Purpose |
| --- | --- |
| `Dockerfile` | Node 22 bookworm slim with headless Chromium libraries and non-root `dev` user |
| `../.devcontainer/devcontainer.json` | Codespaces/devcontainer definition; `postCreateCommand` installs from the lockfiles and runs the doctor |
| `scripts/df-cloud-setup.sh` | `--check-only` (default) or `--install` (Node dependencies only, no weights) |
| `scripts/df-cloud-doctor.sh` | Read-only environment diagnostic |
| `../../.github/workflows/acceptance.yml` | Manual workflow: `workflow_dispatch` only; no push/PR trigger, no render by default |
| `colab/drishyaforge_acceptance.ipynb` | Colab lightweight setup, diagnostics and packaging |
| `kaggle/drishyaforge_acceptance.ipynb` | Kaggle lightweight setup, diagnostics and packaging |

Quick start:

```bash
bash integrations/cloud/scripts/df-cloud-setup.sh --check-only
bash integrations/cloud/scripts/df-cloud-doctor.sh
```

`.github/workflows/ci.yml` runs lightweight checks only. No notebook or workflow here downloads model weights or renders a video by default.
