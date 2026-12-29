#!/usr/bin/env bash
# Checks that each compiled module of an unpacked Linux app is made for the given
# architecture and loads on Ubuntu 22.04, which has glibc 2.35 and a C++ library
# with symbols up to GLIBCXX_3.4.30.
# Usage: check-native-modules.sh <folder of the unpacked app> <x64|arm64>
set -euo pipefail
export LC_ALL=C

folder=$1
case $2 in
  x64) machine='Advanced Micro Devices X86-64' ;;
  arm64) machine='AArch64' ;;
  *) echo "Unknown architecture: $2" >&2; exit 2 ;;
esac
limits=(GLIBC_2.35 GLIBCXX_3.4.30)

modules=$(find "$folder" -name '*.node' -type f)
if [ -z "$modules" ]; then
  echo "::error::No compiled module in $folder"
  exit 1
fi

status=0
fail() {
  echo "::error::$1"
  status=1
}

while IFS= read -r file; do
  if ! header=$(readelf --file-header "$file" 2>/dev/null); then
    fail "$file is not a module for Linux"
    continue
  fi
  found=$(sed -n 's/^ *Machine: *//p' <<<"$header")
  echo "$file: $found"
  [ "$found" = "$machine" ] || fail "$file is made for $found, not for $2"
  versions=$(readelf --version-info "$file")
  for limit in "${limits[@]}"; do
    needed=$({ grep -oE "${limit%_*}_[0-9.]+" <<<"$versions" || true; } | sort -Vu | tail -n 1)
    echo "  needs ${needed:-no ${limit%_*}}"
    [ "$(printf '%s\n' "$limit" "${needed:-$limit}" | sort -V | tail -n 1)" = "$limit" ] ||
      fail "$file needs $needed, newer than $limit"
  done
done <<<"$modules"
exit $status
