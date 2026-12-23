#!/usr/bin/env sh
set -eu

ROOT=$(cd "$(dirname "$0")/../../.." && pwd)
MODE=check
for arg in "$@"; do
  case "$arg" in
    --install) MODE=install ;;
    --check-only) MODE=check ;;
    *) echo "Unknown option: $arg" >&2; exit 2 ;;
  esac
done

if [ -z "${DRISHYAFORGE_HOME:-}" ]; then DRISHYAFORGE_HOME="$ROOT"; fi
if [ -z "${DRISHYAFORGE_WORKSPACE:-}" ]; then
  if [ -d /workspaces/.drishyaforge ]; then DRISHYAFORGE_WORKSPACE=/workspaces/.drishyaforge
  else DRISHYAFORGE_WORKSPACE="$HOME/.drishyaforge-workspace"; fi
fi
export DRISHYAFORGE_HOME DRISHYAFORGE_WORKSPACE
mkdir -p "$DRISHYAFORGE_WORKSPACE"

echo "DrishyaForge cloud setup ($MODE)"
echo "  engine:    $DRISHYAFORGE_HOME"
echo "  workspace: $DRISHYAFORGE_WORKSPACE"
echo "  commit:    $(git -C "$ROOT" rev-parse --short HEAD)"

if [ "$MODE" = install ]; then
  echo "Installing Node dependencies only (no model weights, no rendering)."
  npm ci --prefix "$DRISHYAFORGE_HOME"
  npm ci --ignore-scripts --prefix "$DRISHYAFORGE_HOME/mcp"
fi

echo "Package validation:"
node "$DRISHYAFORGE_HOME/integrations/tooling/validate-packages.mjs"
echo "Next: bash integrations/cloud/scripts/df-cloud-doctor.sh"
echo "Heavy acceptance setup (npm run setup) is a separate, human-approved step."
