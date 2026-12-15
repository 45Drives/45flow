#!/usr/bin/env bash
# Exercise the orchestrator without credentials, network calls or real builds.
set -euo pipefail
cd "$(dirname "$0")/../.."
work="$PWD/.release-test-$$"
mkdir -m 700 "$work"
trap 'rm -rf -- "$work"' EXIT
product="$(node -p "require('./electron-builder.json').productName")"
mkdir -p "$work/bin" "$work/scripts/release"
cp scripts/release/{orchestrate-release.sh,remote-git.mjs} "$work/scripts/release/"
cd "$work"
echo '{"version":"1.2.3"}' > package.json
cat > config <<'EOF'
RUN_LINUX_BUILD=0
RUN_WINDOWS_BUILD=1
RUN_MAC_BUILD=1
WIN_BUILD_HOST=windows
WIN_BUILD_USER=test
WIN_BUILD_MODE=samba
WIN_SAMBA_LOCAL_DIR="$HOME/share"
WIN_SAMBA_UNSIGNED_LOCAL="$HOME/share/unsigned"
WIN_BUILD_CMD='cmd.exe /c "cd repo && yarn install && yarn build:win"'
MAC_ARM_HOST=mac
MAC_ARM_USER=test
MAC_ARM_REPO_DIR=/repo
MAC_FETCH_DIR=/signed/__BUNDLE_TAG__/
REMOTE_GIT_RETRY_SECONDS=0
if [[ "$PRODUCT" == 45Flow ]]; then
  WIN_BUILD_GIT_PULL_CMD='cmd.exe /c "cd repo && git pull --ff-only"'
else
  BUILD_BRANCH=release
  WIN_BUILD_GIT_PULL_CMD='cmd.exe /c "cd repo && git pull --ff-only && git submodule update --init --recursive && git -C houston-common checkout main && git -C houston-common pull --ff-only"'
fi
EOF
cat > bin/ssh <<'EOF'
#!/usr/bin/env bash
set -eu
cmd="${@: -1}"
echo "$cmd" >> "$HOME/calls"
case "$cmd" in
  *"git rev-parse HEAD"*) echo abc123 ;;
  *"No unsigned Windows EXE"*) echo "dist/$PRODUCT-1.2.3-win-x64.exe" ;;
  *"release-mac-build.sh"*)
    if flock -n "$HOME/.cache/45drives-release/macos.lock" true; then exit 50; fi ;;
  *"git fetch origin"*|*"git pull --ff-only"*)
    case "${FAIL:-}" in
      hang) exec sleep 20 ;;
      auth) echo 'Authentication failed; connection closed' >&2; exit 128 ;;
    esac
    if [[ "$cmd" == cmd.exe* && ! -f "$HOME/retried" ]]; then
      touch "$HOME/retried"
      echo 'connection reset by peer' >&2
      exit 128
    fi ;;
esac
EOF
cat > bin/git <<'EOF'
#!/bin/bash
if [[ $1 == rev-parse ]]; then echo abc123; fi
EOF
cat > bin/rsync <<'EOF'
#!/bin/bash
touch "${@: -1}/test-mac.zip"
EOF
cat > bin/scp <<'EOF'
#!/bin/bash
if flock -n "$HOME/.cache/45drives-release/windows-signing.lock" true; then exit 51; fi
touch "${@: -1}"
EOF
ln -s /bin/false bin/yarn
chmod +x bin/{git,rsync,ssh,scp}
fixture() {
  env -i HOME="$work" PATH="$work/bin:$PATH" PRODUCT="$product" "$@"
}
fixture bash scripts/release/orchestrate-release.sh "$work/config" > log 2>&1 || { cat log; exit 1; }
grep -q 'Windows: retrying git' log
grep -q 'cmd.exe /c "set GIT_TERMINAL_PROMPT=0.*git pull --ff-only --no-recurse-submodules' calls
grep -q 'export GIT_TERMINAL_PROMPT=.*cd .*/repo.*git pull --ff-only --no-recurse-submodules' calls
[[ $(grep -c 'yarn build:win' calls) == 1 ]]
if [[ "$product" == 45Flow ]]; then
  [[ $(grep -c 'submodule --quiet update' calls) == 2 ]]
  [[ $(grep -c 'checkout main' calls || :) == 0 ]]
else
  [[ $(grep -c 'cmd.exe .*git fetch origin --no-recurse-submodules' calls) == 2 ]]
  [[ $(grep -c 'git -C houston-common checkout main' calls) == 2 ]]
fi
flock -n "$work/.cache/45drives-release/macos.lock" true
flock -n "$work/.cache/45drives-release/windows-signing.lock" true

for failure in auth hang custom; do
  : > calls
  cmd='cd /repo && git pull --ff-only'
  if [[ "$failure" == custom ]]; then cmd+=' && run-once'; failure=hang; fi
  rc=0
  fixture FAIL="$failure" REMOTE_GIT_TIMEOUT_SECONDS=1 REMOTE_GIT_ATTEMPTS=2 REMOTE_GIT_RETRY_SECONDS=0 \
    node scripts/release/remote-git.mjs Intel "$cmd" ssh > log 2>&1 || rc=$?
  if [[ "$failure" == auth ]]; then
    [[ $rc == 128 && $(wc -l < calls) == 1 ]]
  elif [[ "$cmd" == *run-once ]]; then
    [[ $rc == 124 && $(wc -l < calls) == 1 ]]
  else
    [[ $rc == 124 && $(wc -l < calls) == 2 ]]
  fi
done
echo "$product remote release fixtures passed"
