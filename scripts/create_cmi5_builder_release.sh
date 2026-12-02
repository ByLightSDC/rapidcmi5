#!/bin/bash

# This script builds and packages the most recent cmi5 builder and cmi5 player
# for use within the cmi5 gitlab component

set -e  # Exit immediately if a command exits with a non-zero status

# CONFIGURATION
IMAGE_NAME="${IMAGE_NAME:-registry.global.rangeos.engineering/components/cmi5/cmi5-builder}"
# Defaults to the tag pointing at HEAD, falling back to the most recent tag
# reachable from HEAD; override for a revision build:
#   VERSION=v0.20.0-r3 ./scripts/create_cmi5_builder_release.sh
VERSION="${VERSION:-$(git describe --tags --exact-match 2>/dev/null || git describe --tags --abbrev=0 2>/dev/null || true)}"
if [ -z "$VERSION" ]; then
  echo "❌ No VERSION set and no tags found. Set VERSION=vX.Y.Z and retry." >&2
  exit 1
fi
echo "🏷️  Using version: ${VERSION}"
IS_DEVELOP=false
PLATFORM="${PLATFORM:-linux/amd64}"

# Parse flags
while [[ $# -gt 0 ]]; do
  case $1 in
    --develop)
      IS_DEVELOP=true
      shift
      ;;
    *)
      echo "Unknown option: $1"
      echo "Usage: $0 [--develop]"
      exit 1
      ;;
  esac
done

echo "🔨 Building nx projects..."
npx nx build cc-cmi5-player
npx nx build cmi5-builder

for artifact in dist/apps/cmi5-builder/main.js dist/apps/cmi5-builder/package.json dist/apps/cc-cmi5-player/index.html; do
  if [ ! -f "$artifact" ]; then
    echo "❌ Missing build artifact: $artifact" >&2
    exit 1
  fi
done

if [ "$IS_DEVELOP" = true ]; then
  TAG_VERSION="develop-${VERSION}"
  MOVING_TAG="develop"
else
  TAG_VERSION="${VERSION}"
  MOVING_TAG="latest"
fi

# --provenance/--sbom must be off: with Docker Desktop's containerd image store,
# buildx otherwise pushes an OCI image index with attestation entries, and the
# GitLab registry rejects it with "Invalid tag: missing manifest digest".
echo "🐳 Building and pushing Docker image with tags: ${MOVING_TAG}, ${TAG_VERSION}"
docker buildx build \
  -f apps/cmi5-builder/Dockerfile \
  --platform "$PLATFORM" \
  --provenance=false \
  --sbom=false \
  -t "${IMAGE_NAME}:${MOVING_TAG}" \
  -t "${IMAGE_NAME}:${TAG_VERSION}" \
  --push \
  .

echo "✅ Done!"
