#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SKILLS=(poteto-mode unslop technical-writing how why create-verification-skill interrogate)
TARGET_DIR="$HOME/.gemini/skills"

mkdir -p "$TARGET_DIR"

for skill in "${SKILLS[@]}"; do
  rm -rf "${TARGET_DIR:?}/$skill"
  cp -R "$SCRIPT_DIR/$skill" "$TARGET_DIR/$skill"
  echo "Installed $skill -> $TARGET_DIR/$skill"
done

if [ -f "$SCRIPT_DIR/README.md" ]; then
  cp "$SCRIPT_DIR/README.md" "$TARGET_DIR/README.md"
  echo "Installed README.md -> $TARGET_DIR/README.md"
fi
