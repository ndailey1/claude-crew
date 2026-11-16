#!/bin/sh
# Install the main lock hook into this repo's shared hooks folder: sh scripts/install-main-lock.sh
set -e; d="$(git rev-parse --path-format=absolute --git-common-dir)/hooks"; mkdir -p "$d"; cp "$(dirname "$0")/main-lock-hook.sh" "$d/reference-transaction"; chmod +x "$d/reference-transaction"; echo "main lock installed in $d"
