#!/bin/sh
# Runs the fixture end to end on this machine: builds it, checks out the PR, runs the
# test plan's flows, and prints what each returned. The flow for exactly $50.00 prints
# 5.99 on the PR, which is the planted bug.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
dest=$1
sh "$here/make-repo.sh" "$dest"
dest=$(cd "$dest" && pwd)
cd "$dest/shop"
git checkout -q free-shipping
npm test 2>&1 | grep -E "(pass|fail) [0-9]+$"
for v in 50 50.01 49.99 0; do
  printf '%s -> ' "$v"
  node "$dest/brain/plans/tests/probe-shipping.mjs" "$v"
done
git diff --name-only main...free-shipping
git checkout -q main
