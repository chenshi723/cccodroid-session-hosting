#!/bin/sh
# SPDX-License-Identifier: Apache-2.0
set -eu

base=563ec639d7b6fed8b2591ce2c56abb7bf2bbab37
usage() {
  printf '%s\n' 'Usage: sh scripts/apply-to-cccodroid.sh [--check] /absolute/path/to/fresh-cccodroid-checkout' >&2
  exit 2
}
check=0
if [ "${1-}" = --check ]; then check=1; shift; fi
[ "$#" -eq 1 ] || usage
case "$1" in /*) ;; *) usage ;; esac
here=$(CDPATH='' cd -- "$(dirname -- "$0")/.." && pwd -P)
target=$(CDPATH='' cd -- "$1" && pwd -P)
case "$here/" in "$target/"*) printf '%s\n' 'Keep the hosting repository outside the target source checkout.' >&2; exit 1 ;; esac
if [ "$(git -C "$target" rev-parse --show-toplevel)" != "$target" ] ||
   [ "$(git -C "$target" rev-parse HEAD)" != "$base" ] ||
   [ -n "$(git -C "$target" status --porcelain --untracked-files=all)" ]; then
  printf '%s\n' "Expected a clean v0.8.2 source checkout at $base; no files changed." >&2
  exit 1
fi
for dir in gw/hosting web/hosting; do
  if [ -e "$target/gateway/$dir" ] || [ -L "$target/gateway/$dir" ]; then
    printf '%s\n' "Target already contains gateway/$dir; no files changed." >&2
    exit 1
  fi
done
for file in gw/hosting/core.mjs gw/hosting/engine.mjs gw/hosting/adapter.mjs gw/hosting/index.mjs web/hosting/panel.js web/hosting/panel.css; do
  [ -f "$here/gateway/$file" ] || { printf '%s\n' "Module file missing: $file" >&2; exit 1; }
done
patch="$here/integration/cccodroid-v0.8.2.patch"
git -C "$target" apply --check --index "$patch"
if [ "$check" -eq 1 ]; then
  printf '%s\n' 'Hosting patch and module sources verified; no files changed.'
  exit 0
fi
git -C "$target" apply "$patch"
mkdir -p "$target/gateway/gw/hosting" "$target/gateway/web/hosting"
for file in gw/hosting/core.mjs gw/hosting/engine.mjs gw/hosting/adapter.mjs gw/hosting/index.mjs web/hosting/panel.js web/hosting/panel.css; do
  cp "$here/gateway/$file" "$target/gateway/$file"
done
printf '%s\n' 'Session hosting installed into the source checkout. Review git status, then build or run the isolated tests.'
