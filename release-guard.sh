#!/usr/bin/env bash
# Keeps an older release from going live over a newer one, whatever order they
# are approved in. Same file in gemkom-backend, office-gemkom-app and
# workshop-gemkom-app; called from cloudbuild.yaml:
#
#   release-guard.sh <name> start   first step: says this release is running
#   release-guard.sh <name> check   right before publishing: stops this release
#                                   if a newer one is live or running
#   release-guard.sh <name> done    after publishing: says this one is live
#
# "Newer" is the date of the commit on main, not the order of the clicks. To go
# back to an older version use the version list in Google (Cloud Run revisions,
# Firebase release history); an old release stops here on purpose.
set -euo pipefail

name=$1 action=$2
notes=${RELEASE_NOTES:-gs://gemkom-web-asset-history/releases}/$name
# A release takes at most an hour: one that started earlier and never went live
# has failed, and no longer holds the others back.
running=3600

read -r mine sha < <(git -c safe.directory='*' log -1 --format='%ct %h')
now=$(date +%s)
[[ $mine =~ ^[0-9]+$ ]] || { echo "Can't read this release's commit date."; exit 1; }

put() { echo "$sha" | gcloud storage cp - "$notes/$1" --quiet; }

case $action in
  start)
    put "started-$mine-$sha-$now"
    ;;
  check)
    # Never empty: this release's own note is there. Unreadable stops the release.
    list=$(gcloud storage ls "$notes/")
    while read -r note; do
      IFS=- read -r state date other at <<< "${note##*/}"
      [[ $date =~ ^[0-9]+$ ]] && (( date > mine )) || continue
      if [[ $state == live ]]; then
        echo "STOPPED, nothing was published: $other is newer than $sha and is already live."
        exit 1
      elif [[ $state == started && $at =~ ^[0-9]+$ ]] && (( now - at < running )); then
        echo "STOPPED, nothing was published: $other is newer than $sha and is being released now."
        echo "If $other fails, fix it with a new change, or retry this release an hour after $other started."
        exit 1
      fi
    done <<< "$list"
    echo "$sha is the newest release: going on."
    ;;
  done)
    # Already published: a problem here must not make the release look failed.
    put "live-$mine-$sha" || echo "WARNING: could not note that $sha is live."
    for note in $(gcloud storage ls "$notes/" || true); do
      IFS=- read -r _ date _ <<< "${note##*/}"
      if [[ $date =~ ^[0-9]+$ ]] && (( date < mine )); then
        gcloud storage rm "$note" --quiet || true
      fi
    done
    ;;
  *)
    echo "Unknown action: $action"; exit 1
    ;;
esac
