#!/usr/bin/env bash
# Runs one command in a sandbox with an empty home folder and no network, so
# that an old release cannot reach real projects, settings or update servers.
# Usage: sandbox.sh <work folder> <app folder> <command> [arguments...]
# Inside the sandbox they are /work and /app, and /repo is this repository.
set -euo pipefail

work=$(realpath "$1")
app=$(realpath "$2")
shift 2
repo=$(realpath "$(dirname "${BASH_SOURCE[0]}")/../..")
modules=$(realpath "${OLD_COURSES_NODE_MODULES:-$repo/node_modules}")
node=$(dirname "$(dirname "$(realpath "$(command -v node)")")")
mkdir -p "$work/home" "$work/tmp"

args=(
  --unshare-net --unshare-pid --die-with-parent --clearenv
  --ro-bind /usr /usr --ro-bind /etc /etc --ro-bind /sys /sys
  --symlink usr/bin /bin --symlink usr/sbin /sbin
  --symlink usr/lib /lib --symlink usr/lib64 /lib64
  --proc /proc --dev /dev --dev-bind-try /dev/dri /dev/dri --tmpfs /run
  --bind "$work" /work --bind "$work/tmp" /tmp
  --ro-bind "$app" /app --ro-bind "$node" /node
  --ro-bind "$repo/scripts/old-courses" /repo/scripts/old-courses
  --ro-bind "$modules" /repo/node_modules
  --setenv HOME /work/home --setenv XDG_CONFIG_HOME /work/home/.config
  --setenv TMPDIR /tmp --setenv PATH /node/bin:/usr/bin
  --setenv LANG C.UTF-8 --setenv TZ UTC
  --chdir /work
)
# Chrome is outside /usr on most distributions.
[ -d /opt/google ] && args+=(--ro-bind /opt/google /opt/google)
if [ -n "${DISPLAY:-}" ]; then
  args+=(--ro-bind /tmp/.X11-unix /tmp/.X11-unix --setenv DISPLAY "$DISPLAY")
  if [ -f "${XAUTHORITY:-$HOME/.Xauthority}" ]; then
    args+=(--ro-bind "${XAUTHORITY:-$HOME/.Xauthority}" /work/.xauth)
    args+=(--setenv XAUTHORITY /work/.xauth)
  fi
fi
exec bwrap "${args[@]}" "$@"
