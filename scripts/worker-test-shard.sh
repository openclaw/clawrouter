#!/usr/bin/env bash
set -euo pipefail
export LC_ALL=C
[[ $# == 1 && $1 =~ ^[1-4]$ ]] || { echo 'Expected Worker shard 1..4' >&2; exit 1; }
files=()
index=0
for file in worker/test/*.test.mjs; do
  [[ -f "$file" ]] || exit 1
  case "${file##*/}" in
    minimax-search-workerd.test.mjs|background-runtime.test.mjs) shard=1 ;;
    access-evidence-workerd.test.mjs|copilot-public-workerd.test.mjs) shard=2 ;;
    litellm-model-discovery.test.mjs|bifrost-model-discovery.test.mjs|usage-complete-bounds.test.mjs) shard=3 ;;
    minimax-video-workerd.test.mjs|usage-ledger-rows-workerd.test.mjs) shard=4 ;;
    *) shard=$((index % 4 + 1)); index=$((index + 1)) ;;
  esac
  if [[ $shard == "$1" ]]; then files+=("$file"); fi
done
((${#files[@]} > 0)) || exit 1
exec node --test --test-reporter=./scripts/worker-test-failure-reporter.mjs --test-reporter-destination=stdout "${files[@]}"
