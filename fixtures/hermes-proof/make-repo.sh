#!/bin/sh
# Builds the gate 1 review fixture in a folder of your choice:
#   <dest>/shop   a throwaway git repo: main holds the base, branch free-shipping holds the PR
#   <dest>/brain  a minimal brain: captain.json with a plans slot, the plan and its test plan
# The PR carries one planted bug for the reviewer to find. Nothing here talks to GitHub.
set -eu

if [ $# -ne 1 ]; then
  echo "usage: sh make-repo.sh <dest>" >&2
  exit 2
fi
here=$(cd "$(dirname "$0")" && pwd)
dest=$1
if [ -e "$dest/shop" ] || [ -e "$dest/brain" ]; then
  echo "make-repo: $dest/shop or $dest/brain already exists; pick an empty folder" >&2
  exit 1
fi
mkdir -p "$dest"
dest=$(cd "$dest" && pwd)

cp -R "$here/brain" "$dest/brain"
mkdir "$dest/shop"
cp -R "$here/base/." "$dest/shop/"

cd "$dest/shop"
g() { git -c user.name="Fixture" -c user.email="fixture@example.com" "$@"; }
g init -q -b main
g add -A
g commit -q -m "Add shipping"
g checkout -q -b free-shipping
cp -R "$here/pr/." "$dest/shop/"
g add -A
g commit -q -m "Ship orders of \$50 or more free"
g checkout -q main

echo "repo:  $dest/shop (main, free-shipping at $(git rev-parse --short free-shipping))"
echo "brain: $dest/brain"
