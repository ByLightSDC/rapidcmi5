#!/usr/bin/env bash
# Says whether a push to a release branch holds exactly what the pull request behind it
# was tested with, so that the browser suites do not have to run a second time. It
# writes "same=true" or "same=false" to the output of the step. Every doubt, and every
# answer that GitHub does not give, counts as "false", which runs the suites.
#
# It needs GH_TOKEN, GITHUB_REPOSITORY, GITHUB_REF_NAME, GITHUB_SHA and BEFORE_SHA, the
# commit the branch stood at before the push.
set -uo pipefail

answer() {
  echo "$2"
  echo "same=$1" >> "${GITHUB_OUTPUT:-/dev/stdout}"
  exit 0
}

pull=$(gh api "repos/$GITHUB_REPOSITORY/commits/$GITHUB_SHA/pulls" --jq \
  'map(select(.merged_at != null and .base.ref == env.GITHUB_REF_NAME)) | first // empty | "\(.number) \(.head.sha)"') \
  || answer false 'GitHub did not say which pull request this commit came from.'
read -r number head <<< "$pull"
[ -n "${head:-}" ] || answer false 'No merged pull request belongs to this commit.'

git fetch --quiet --no-tags origin "refs/pull/$number/head" \
  || answer false "The branch of pull request $number could not be read."

# A pull request is tested together with its base. The result is the same as its own
# branch only when the branch already holds everything that the base had.
git merge-base --is-ancestor "$BEFORE_SHA" "$head" \
  || answer false "Pull request $number did not hold the newest state of $GITHUB_REF_NAME."
[ "$(git rev-parse "$head^{tree}")" = "$(git rev-parse "$GITHUB_SHA^{tree}")" ] \
  || answer false "The files differ from those of pull request $number."

# Only the newest run counts. An older green one says nothing when a later run of the
# same files failed or has not ended.
run=$(gh api "repos/$GITHUB_REPOSITORY/actions/workflows/ci.yml/runs?head_sha=$head&event=pull_request" \
  --jq '.workflow_runs | max_by(.run_number) // empty | select(.conclusion == "success") | .id') \
  || answer false 'GitHub did not list the test runs.'
[ -n "$run" ] || answer false "The newest run for the last commit of pull request $number is not green."

# A job that was skipped tested nothing, so a green run alone is not enough. The jobs
# that only serve a push never run for a pull request.
missing=$(gh api "repos/$GITHUB_REPOSITORY/actions/runs/$run/jobs?per_page=100" --jq \
  'if .total_count == 0 or .total_count > 100 then "unknown" else [.jobs[] | select(.conclusion != "success" and .name != "Compare with the tested pull request") | .name] | join(", ") end') \
  || answer false 'GitHub did not list the jobs of the test run.'
[ -z "$missing" ] || answer false "Jobs that did not run for pull request $number: $missing"

answer true "Pull request $number was tested with exactly these files."
