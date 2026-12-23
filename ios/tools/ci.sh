#!/usr/bin/env bash
# Continuous-integration checks, identical locally and in GitHub Actions (.github/workflows/genmed-ci.yml).
#   ios/tools/ci.sh                       # default simulator
#   DESTINATION='platform=iOS Simulator,name=iPad Pro 13-inch (M4)' ios/tools/ci.sh
# Needs no private data: every test uses invented fixtures. Needs Python 3, Node 22.7+ and Xcode; no packages to install.
set -euo pipefail
cd "$(dirname "$0")/../.."

echo "== server tests"
python3 -m unittest discover -s app/tests

echo "== web app tests"
node --test web/tests/*.test.mjs

echo "== project file is reproducible"
python3 ios/tools/generate_project.py >/dev/null

echo "== iOS unit tests"
DESTINATION="${DESTINATION:-platform=iOS Simulator,name=iPhone 17 Pro}"
xcodebuild test -project ios/GenMed.xcodeproj -scheme GenMed -destination "$DESTINATION" \
  -derivedDataPath "${DERIVED_DATA:-build/DerivedData}" -quiet

echo "== Release build"
xcodebuild build -project ios/GenMed.xcodeproj -scheme GenMed -configuration Release \
  -destination 'generic/platform=iOS Simulator' -derivedDataPath "${DERIVED_DATA:-build/DerivedData}" -quiet
echo "CI passed"
