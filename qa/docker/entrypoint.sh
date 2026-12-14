#!/usr/bin/env bash
# Runs inside the tester container. Writes the plugin's options into the container's own Claude Code
# settings from the environment (the env file the coordinator passes with --env-file), then runs one
# headless round. No value is printed.
set -euo pipefail

: "${CLAUDE_CODE_OAUTH_TOKEN:?missing in the env file}"
: "${LOADCRAFT_API_TOKEN:?missing in the env file}"
: "${QA_PROMPT:?missing: set by run-round.sh}"

# The target repository: mounted read-only at /target, cloned here (tracked files and history only),
# so the tester never writes the real one.
if [ ! -d /work/repo ]; then
  git -c safe.directory='*' clone -q --no-hardlinks /target /work/repo
fi
cd /work/repo

if [ "${QA_MODE:-full}" = fast ]; then
  mkdir -p loadcraft
  # The documentation the target already has (untracked in its repository, so not in the clone).
  [ -f /target/loadcraft/openapi.json ] && cp /target/loadcraft/openapi.json loadcraft/openapi.json
  # The binding to qa-base, kept between rounds.
  [ -f /base/project.json ] && cp /base/project.json loadcraft/project.json
fi

# Target values from the env file: every QA_TARGET_ENV_<NAME>=<value> becomes <NAME>=<value> in the
# clone's loadcraft/.env, for project_save_env headers (from_env). Never printed.
if env | grep -q '^QA_TARGET_ENV_'; then
  mkdir -p loadcraft
  ( umask 077
    env | grep '^QA_TARGET_ENV_' | sed 's/^QA_TARGET_ENV_//' > loadcraft/.env )
fi
for name in $(env | grep -o '^QA_TARGET_ENV_[A-Za-z0-9_]*'); do unset "$name"; done

mkdir -p "$HOME/.claude"
jq -n \
  --arg url "${QA_LOADCRAFT_URL:-http://localhost:5173}" \
  --arg api "${QA_LOADCRAFT_API_URL:-http://host.docker.internal:8001/api/v1}" \
  --arg token "$LOADCRAFT_API_TOKEN" \
  --arg locale "${QA_LOCALE:-pl}" \
  '{ pluginConfigs: { "loadcraft@inline": { options: {
      loadcraft_url: $url, api_url: $api, api_token: $token, locale: $locale, demo: false,
      unattended: true } } } }' \
  > "$HOME/.claude/settings.json"
chmod 0600 "$HOME/.claude/settings.json"
# Skip the first-run onboarding of an interactive session; -p does not need it, but be explicit.
echo '{"hasCompletedOnboarding": true}' > "$HOME/.claude.json"

save_base() {
  if [ "${QA_MODE:-full}" = fast ] && [ -f loadcraft/project.json ] && [ ! -f /base/project.json ]; then
    cp loadcraft/project.json /base/project.json
  fi
}
trap save_base EXIT TERM

claude -p "$QA_PROMPT" \
  --plugin-dir /plugin \
  --plugin-dir /plugin/qa \
  --permission-mode bypassPermissions \
  --model "${QA_MODEL:-claude-opus-5-5}" \
  --output-format stream-json --verbose \
  ${QA_MAX_TURNS:+--max-turns "$QA_MAX_TURNS"}
