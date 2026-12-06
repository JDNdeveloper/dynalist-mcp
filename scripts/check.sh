#!/usr/bin/env bash
set -uo pipefail

# Run every check step concurrently. Each step's output is buffered and
# printed only if the step fails, so failures are not interleaved with the
# other steps' output. Exits non-zero if any step fails.
#
# Results are reported in list order. generate-docs is listed first
# because it finishes in well under a second, so its result appears right
# away and the regenerated docs are ready to review while the slower steps
# run.

steps=(generate-docs typecheck lint test test:worker)

log_dir=$(mktemp --directory)
trap 'rm -rf "$log_dir"' EXIT

declare -A pids
for step in "${steps[@]}"; do
  bun run "$step" > "$log_dir/$step.log" 2>&1 &
  pids[$step]=$!
done

failed=()
for step in "${steps[@]}"; do
  if wait "${pids[$step]}"; then
    echo "ok    $step"
  else
    echo "FAIL  $step"
    failed+=("$step")
  fi
done

for step in "${failed[@]}"; do
  echo
  echo "===== $step output ====="
  cat "$log_dir/$step.log"
done

if [ ${#failed[@]} -ne 0 ]; then
  exit 1
fi
