#!/usr/bin/env bash
# Builds the shop fixture, with its git history, in the empty workspace of the run, and takes the
# API description out of the repository: this customer has none.
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
build="$(mktemp -d)"
"$here/../fixtures/shop/init-fixture.sh" "$build/shop" >/dev/null
cp -a "$build/shop/." .
rm -rf "$build"
git rm -q loadcraft/openapi.json
git commit -q -m "remove the API description"
