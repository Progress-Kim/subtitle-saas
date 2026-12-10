#!/usr/bin/env bash
# Run every CueLingo check in order.
set -u
cd "$(dirname "$0")/.."

export LD_LIBRARY_PATH="${LD_LIBRARY_PATH:-}:/workspace/.libs/root/usr/lib/x86_64-linux-gnu"
export FONTCONFIG_FILE="$(pwd)/tests/fonts.conf"

fail=0
echo "== build =="
python3 build.py --check || fail=1
echo "== engine =="
python3 tests/run_core.py || fail=1
echo "== worker =="
python3 tests/run_worker.py || fail=1
echo "== auth =="
python3 tests/run_auth.py || fail=1
echo "== rules =="
python3 tests/check_rules.py || fail=1
echo "== static =="
python3 tests/check_static.py || fail=1
echo "== browser =="
python3 tests/test_ui.py --no-shots || fail=1
echo "== screenshots =="
python3 tests/capture.py || fail=1

if [ "$fail" -eq 0 ]; then echo "ALL CHECKS PASSED"; else echo "SOME CHECKS FAILED"; fi
exit "$fail"
