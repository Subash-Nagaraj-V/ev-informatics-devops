#!/usr/bin/env bash
# Frees Docker build cache and dangling images. Never touches volumes.
set -euo pipefail

MIN_FREE_GB="${MIN_FREE_GB:-5}"

docker builder prune -f
docker image prune -f

free_gb=$(df --output=avail -BG / | tail -n 1 | tr -dc '0-9')
echo "Free disk: ${free_gb} GB"
if (( free_gb < MIN_FREE_GB )); then
  echo "WARNING: below ${MIN_FREE_GB} GB" >&2
  exit 1
fi
