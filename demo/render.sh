#!/usr/bin/env bash
# Render the demo from a clean package install.
#
# Usage: demo/render.sh
# Output: demo/index.html (self-contained)
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$root"

if ! command -v quarto >/dev/null 2>&1; then
  echo "quarto is required: https://quarto.org/docs/get-started/" >&2
  exit 1
fi

mkdir -p .Rlib
R CMD INSTALL --library="$root/.Rlib" . >/dev/null

cd demo
R_LIBS_USER="$root/.Rlib" RGL_USE_NULL=TRUE quarto render index.qmd --output index.html
R_LIBS_USER="$root/.Rlib" RGL_USE_NULL=TRUE quarto render srilanka.qmd --output srilanka.html

echo "wrote $root/demo/index.html"
echo "wrote $root/demo/srilanka.html"
