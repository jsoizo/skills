#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/../../.." && pwd)"
LOCK_FILE="$REPO_ROOT/packages/pstack/upstream.json"
REF="${1:-main}"

if [[ -n "$(git -C "$REPO_ROOT" status --porcelain)" ]]; then
  echo "Working tree is not clean. Commit or stash changes before updating the pstack subtree." >&2
  exit 1
fi

TMP_DIR="$(mktemp -d "${TMPDIR:-/tmp}/pstack-upstream.XXXXXX")"
cleanup() {
  rm -rf "$TMP_DIR"
}
trap cleanup EXIT

git clone --no-checkout https://github.com/cursor/plugins.git "$TMP_DIR/upstream" >/dev/null 2>&1
UPSTREAM="$TMP_DIR/upstream"
git -C "$UPSTREAM" sparse-checkout init --cone >/dev/null 2>&1
git -C "$UPSTREAM" sparse-checkout set pstack cursor-team-kit >/dev/null 2>&1
git -C "$UPSTREAM" checkout "$REF" >/dev/null 2>&1

COMMIT="$(git -C "$UPSTREAM" rev-parse HEAD)"
VERSION="$(git -C "$UPSTREAM" show "$COMMIT:pstack/plugin.json" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>process.stdout.write(JSON.parse(s).version))')"
TEAMKIT_VERSION="$(git -C "$UPSTREAM" show "$COMMIT:cursor-team-kit/.cursor-plugin/plugin.json" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>process.stdout.write(JSON.parse(s).version))')"
TEAMKIT_SKILLS="$(node - "$LOCK_FILE" <<'NODE'
const fs = require("node:fs")
const lock = JSON.parse(fs.readFileSync(process.argv[2], "utf8"))
process.stdout.write((lock.cursorTeamKit?.skills || ["deslop"]).join(" "))
NODE
)"
SPLIT="$(git -C "$UPSTREAM" subtree split --prefix=pstack "$COMMIT" 2>/dev/null)"
git -C "$UPSTREAM" branch -f upstream-pstack "$SPLIT"

echo "Updating vendor/pstack from cursor/plugins@$COMMIT (pstack $VERSION, cursor-team-kit $TEAMKIT_VERSION)"
git -C "$REPO_ROOT" subtree pull --prefix=vendor/pstack "$UPSTREAM" upstream-pstack --squash

TEAMKIT_VENDOR="$REPO_ROOT/packages/pstack/vendor/cursor-team-kit"
rm -rf "$TEAMKIT_VENDOR"
mkdir -p "$TEAMKIT_VENDOR"
git -C "$UPSTREAM" show "$COMMIT:cursor-team-kit/LICENSE" > "$TEAMKIT_VENDOR/LICENSE"
for skill in $TEAMKIT_SKILLS; do
  mkdir -p "$TEAMKIT_VENDOR/$skill"
  git -C "$UPSTREAM" show "$COMMIT:cursor-team-kit/skills/$skill/SKILL.md" > "$TEAMKIT_VENDOR/$skill/SKILL.md"
done

node - "$LOCK_FILE" "$REF" "$COMMIT" "$SPLIT" "$VERSION" "$TEAMKIT_VERSION" <<'NODE'
const fs = require("node:fs")
const [lockFile, ref, commit, splitCommit, version, teamKitVersion] = process.argv.slice(2)
const lock = JSON.parse(fs.readFileSync(lockFile, "utf8"))
Object.assign(lock, { ref, commit, splitCommit, version })
if (lock.cursorTeamKit) {
  Object.assign(lock.cursorTeamKit, { commit, version: teamKitVersion })
}
fs.writeFileSync(lockFile, `${JSON.stringify(lock, null, 2)}\n`)
NODE

echo "Updated packages/pstack/upstream.json and packages/pstack/vendor/cursor-team-kit. Review git status and commit the subtree update with the lock file."
