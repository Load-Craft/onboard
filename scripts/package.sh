#!/usr/bin/env bash
# Packages each stand-alone skill from skills/ into its own downloadable ZIP in dist/.
# Skills that need the MCP server (the guiding skill and the two commands) are left out:
# a ZIP without the server would not work. They ship only with the plugin.
#
# The ZIPs are reproducible: the same tree gives the same bytes. Each skill is copied to a temporary
# folder without files a system or a tool leaves behind (__pycache__, .DS_Store), every entry gets
# the same time (1980-01-01 00:00 UTC, the earliest a ZIP can hold), the entries go in byte order,
# and zip stores no extra attributes (-X) and no entries for folders (-D).
# tests/package.spec.ts compares the content of each ZIP in dist/ with its skill folder.
set -euo pipefail

cd "$(dirname "$0")/.."
mkdir -p dist
rm -f dist/*.zip

STANDALONE=(loadcraft-openapi loadcraft-journeys loadcraft-asyncapi loadcraft-overview)

# Under $TMPDIR when it is set: macOS mktemp -d without a template ignores it.
stage="$(mktemp -d "${TMPDIR:-/tmp}/lc-package.XXXXXX")"
trap 'rm -rf -- "$stage"' EXIT
export TZ=UTC LC_ALL=C

for name in "${STANDALONE[@]}"; do
  cp -R "skills/$name" "$stage/$name"
  find "$stage/$name" \( -name __pycache__ -o -name .DS_Store \) -prune -exec rm -rf -- {} +
  find "$stage/$name" -exec touch -t 198001010000.00 {} +
  (cd "$stage" && find "$name" -type f | sort | zip -X -D -q "$OLDPWD/dist/${name}.zip" -@)
  echo "dist/${name}.zip"
done
