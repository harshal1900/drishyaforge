#!/usr/bin/env sh
set -eu

ROOT=$(cd "$(dirname "$0")/../../.." && pwd)
DRISHYAFORGE_HOME=${DRISHYAFORGE_HOME:-$ROOT}
export DRISHYAFORGE_HOME
if [ -z "${DRISHYAFORGE_WORKSPACE:-}" ]; then
  if [ -d /workspaces/.drishyaforge ]; then DRISHYAFORGE_WORKSPACE=/workspaces/.drishyaforge
  else DRISHYAFORGE_WORKSPACE="$HOME/.drishyaforge-workspace"; fi
fi
export DRISHYAFORGE_WORKSPACE
mkdir -p "$DRISHYAFORGE_WORKSPACE"

failed=0
report() {
  if [ "$2" = ok ]; then printf '%s %-24s %s\n' OK "$1" "$3"
  elif [ "$2" = miss ]; then printf '%s %-24s %s\n' MISS "$1" "$3"; failed=$((failed + 1))
  else printf '%s %-24s %s\n' SKIP "$1" "$3"; fi
}

if command -v node >/dev/null 2>&1; then
  node -e 'const [a,b]=process.versions.node.split(".").map(Number); process.exit(a>22||(a===22&&b>=18)?0:1)' \
    && report 'Node.js 22.18+' ok "$(node -v)" || report 'Node.js 22.18+' miss "$(node -v)"
else report 'Node.js 22.18+' miss 'not installed'; fi
command -v git >/dev/null 2>&1 && report 'git' ok "$(git --version)" || report 'git' miss 'not installed'
[ -f "$DRISHYAFORGE_HOME/engine/cli.mjs" ] && report 'engine/cli.mjs' ok present || report 'engine/cli.mjs' miss absent
[ -f "$DRISHYAFORGE_HOME/mcp/server.mjs" ] && report 'mcp/server.mjs' ok present || report 'mcp/server.mjs' miss absent
[ -f "$DRISHYAFORGE_HOME/mcp/node_modules/@modelcontextprotocol/sdk/package.json" ] \
  && report 'MCP dependencies' ok installed \
  || report 'MCP dependencies' miss 'run: npm ci --ignore-scripts --prefix mcp'
[ -d "$DRISHYAFORGE_HOME/node_modules/remotion" ] \
  && report 'engine dependencies' ok installed \
  || report 'engine dependencies' miss 'run: bash integrations/cloud/scripts/df-cloud-setup.sh --install'
[ -w "$DRISHYAFORGE_WORKSPACE" ] && report 'workspace' ok "$DRISHYAFORGE_WORKSPACE" || report 'workspace' miss 'not writable'
[ -f "$DRISHYAFORGE_HOME/.githooks/pre-commit" ] \
  && report 'safety hooks' ok "$(git -C "$ROOT" config --get core.hooksPath || echo 'available in .githooks')" \
  || report 'safety hooks' miss 'missing .githooks'
node "$DRISHYAFORGE_HOME/integrations/tooling/validate-packages.mjs" >/dev/null 2>&1 \
  && report 'plugin manifests' ok valid || report 'plugin manifests' miss 'run validate-packages.mjs'
command -v docker >/dev/null 2>&1 && report 'docker (optional)' ok available || report 'docker (optional)' skip 'not present'
[ -f "$DRISHYAFORGE_HOME/tts/node_modules/kokoro-js/package.json" ] \
  && report 'local voice (optional)' ok installed \
  || report 'local voice (optional)' skip 'not installed; no weights downloaded'

echo "Commit: $(git -C "$ROOT" rev-parse HEAD)"
echo "No media rendered. No weights downloaded. No external services contacted."
exit "$failed"
