#!/usr/bin/env bash
# Runs one QA round in a fresh tester container (qa/docker/README.md).
#
#   qa/docker/run-round.sh --target-repo <path> [--full] [--scenarios "a b c"] [--env-file <path>]
#                          [--api <url>] [--frontend <url>] [--max-turns N] [--minutes M] [--build]
#
# Fast mode (the default, 5-10 min): the project qa-base is reused across rounds (its
# loadcraft/project.json is kept in qa/work/base/), the target's loadcraft/openapi.json is copied into
# the clone, load tests use 1-2 users for 30 s, and the container is stopped after --minutes (10).
# --full starts from nothing: a new qa-<stamp> project, documentation generated, every scenario.
#
# The onboard repository is mounted read-only (the plugin as it is on disk now, no reload); the
# target repository is mounted read-only and cloned inside the container into qa/work/<stamp>/repo, so
# the real one is never written; the report lands in qa/reports/. qa/work/ and qa/reports/ are
# git-ignored.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
IMAGE="loadcraft-qa-tester"
ENV_FILE="$HOME/.config/loadcraft-qa/env"
TARGET_REPO=""
FULL=0
SCENARIOS=""
API="http://localhost:29000"
FRONTEND="http://localhost:29002"
MAX_TURNS="150"
MINUTES="10"
BUILD=0

while [ $# -gt 0 ]; do
  case "$1" in
    --target-repo) TARGET_REPO="$2"; shift 2 ;;
    --full) FULL=1; shift ;;
    --scenarios) SCENARIOS="$2"; shift 2 ;;
    --env-file) ENV_FILE="$2"; shift 2 ;;
    --api) API="$2"; shift 2 ;;
    --frontend) FRONTEND="$2"; shift 2 ;;
    --max-turns) MAX_TURNS="$2"; shift 2 ;;
    --minutes) MINUTES="$2"; shift 2 ;;
    --build) BUILD=1; shift ;;
    *) echo "unknown argument: $1" >&2; exit 2 ;;
  esac
done

[ -n "$TARGET_REPO" ] || { echo "--target-repo is required" >&2; exit 2; }
[ -f "$ENV_FILE" ] || { echo "env file not found: $ENV_FILE (qa/docker/README.md)" >&2; exit 2; }

if [ -z "$SCENARIOS" ]; then
  if [ "$FULL" = 1 ]; then
    SCENARIOS="band-phrase-click local-env-before-create happy-docs-to-report run-end-band resume-interrupted fresh-slot-key-column"
  else
    SCENARIOS="happy-docs-to-report run-end-band"
  fi
fi

if [ "$BUILD" = 1 ] || ! docker image inspect "$IMAGE" >/dev/null 2>&1; then
  docker build -q -t "$IMAGE" "$ROOT/qa/docker" >/dev/null
fi

STAMP="$(date -u +%Y-%m-%d-%H%M%S)"
WORK="$ROOT/qa/work/$STAMP"
BASE="$ROOT/qa/work/base"
# Session files of every round, in the format claude-devtools reads.
SESSIONS="$ROOT/qa/work/claude-home/projects"
mkdir -p "$WORK" "$BASE" "$ROOT/qa/reports" "$SESSIONS"
# The clone is made inside the container (entrypoint.sh): the coordinator's sandbox protects every
# .git/config and .git/hooks, so it cannot make one here.
TARGET_REPO="$(cd "$TARGET_REPO" && pwd)"

if [ "$FULL" = 1 ]; then
  PROJECT_TEXT="New project named qa-$STAMP. Generate the documentation as the scenarios say. \
Load tests: at most 5 users and 60 s."
  QA_MODE="full"
else
  PROJECT_TEXT="FAST MODE (finish within $MINUTES minutes): reuse the project qa-base. When \
loadcraft/project.json exists in the workspace it is already bound to the base project (reuse it even if its name is not qa-base): do not create another \
project and skip the setup steps that are already done (process_get_status says what is). When it does \
not exist, create qa-base once with project_create. loadcraft/openapi.json is ready in the workspace: \
use it, never generate documentation. Load tests: 1-2 users for 30 s. Prefer flows, scenarios and data \
that already exist in qa-base over building new ones."
  QA_MODE="fast"
fi

# What only this target needs (its key header, env file, routes): kept out of the repository, in
# qa/work/target-notes.md (git-ignored), appended to the tester's request as written.
TARGET_NOTES=""
[ -f "$ROOT/qa/work/target-notes.md" ] && TARGET_NOTES="$(cat "$ROOT/qa/work/target-notes.md")"

REPORT="/plugin/qa/reports/$STAMP-session.md"
PROMPT="Use the loadcraft-qa skill. You are the QA tester; no person is present and no coordinator \
session can be messaged from this container: skip the SendMessage step. Run these scenarios in order: \
$SCENARIOS. Target: shop API $API, frontend $FRONTEND (these are the addresses LoadCraft stores and \
reaches; from inside this container the same host is host.docker.internal). The LoadCraft instance is \
local (web app http://localhost:5173) and allows private addresses. $PROJECT_TEXT Environment local, no \
protected environment. Answer the plugin's questions only from the scenarios; an unscripted one takes \
the recommended option and goes to Guesses. $TARGET_NOTES Do not delete any project (an API \
token cannot). Never fix anything. Write the full session report to $REPORT before you run out of time: \
write it early and update it after each scenario."

docker run --rm \
  --name "loadcraft-qa-$STAMP" \
  --add-host=host.docker.internal:host-gateway \
  --env-file "$ENV_FILE" \
  -e QA_PROMPT="$PROMPT" \
  -e QA_MODE="$QA_MODE" \
  -e QA_MAX_TURNS="$MAX_TURNS" \
  -v "$ROOT:/plugin:ro" \
  -v "$ROOT/qa/reports:/plugin/qa/reports" \
  -v "$TARGET_REPO:/target:ro" \
  -v "$WORK:/work" \
  -v "$BASE:/base" \
  -v "$SESSIONS:/home/node/.claude/projects" \
  -w /work \
  "$IMAGE" > "$WORK/transcript.jsonl" 2> "$WORK/stderr.log" &
RUN_PID=$!

# Hard time limit: stop the container after MINUTES (it keeps what it wrote).
( sleep $((MINUTES * 60)); docker stop -t 20 "loadcraft-qa-$STAMP" >/dev/null 2>&1 \
  && echo "stopped after $MINUTES min" >> "$WORK/stderr.log" ) &
TIMER_PID=$!

status=0
wait "$RUN_PID" || status=$?
kill "$TIMER_PID" 2>/dev/null || true

echo "round $STAMP ($QA_MODE) finished (exit $status)"
echo "report:     $ROOT/qa/reports/$STAMP-session.md"
echo "transcript: $WORK/transcript.jsonl"
echo "sessions:   $SESSIONS"
exit "$status"
