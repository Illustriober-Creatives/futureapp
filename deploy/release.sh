#!/usr/bin/env bash
# Release the latest main of Listi on the VPS.
#
# Installed by the operator as a root-owned copy (see deploy/DEPLOY.md):
#   sudo install -o root -g root -m 0755 deploy/release.sh /usr/local/sbin/listi-release
#
# Usage:
#   sudo listi-release            pull main, build, restart the API, check health
#   sudo listi-release --dry-run  show what would be released and change nothing
#
# Safety rules:
# - Only fast-forwards the checkout to origin/main. A dirty or diverged checkout stops the release.
# - git and npm run as the owner of the checkout, never as root. Only the service restart uses root.
# - A release that adds a file under server/migrations/ is refused: migrations are applied by the
#   operator. Apply the migration and release by hand as described in deploy/DEPLOY.md.
# - If a build fails or the health check fails after the restart, the checkout goes back to the
#   previous commit, is rebuilt and the API restarted, and the script exits non-zero.

set -euo pipefail

APP_DIR=/opt/listi
SERVICE=listi-api
HEALTH_URL=http://127.0.0.1:4100/api/health
BRANCH=main
LOCK_FILE=/run/listi-release.lock

DRY_RUN=0
case "${1-}" in
  "") ;;
  --dry-run) DRY_RUN=1 ;;
  *) echo "usage: listi-release [--dry-run]" >&2; exit 2 ;;
esac
if [ "$#" -gt 1 ]; then
  echo "usage: listi-release [--dry-run]" >&2
  exit 2
fi

log() { echo "[listi-release] $*"; logger -t listi-release -- "$*" 2>/dev/null || true; }
die() { log "ERROR: $*"; exit 1; }

[ "$(id -u)" -eq 0 ] || { echo "run with sudo" >&2; exit 2; }
[ -d "$APP_DIR/.git" ] || die "$APP_DIR is not a git checkout"

exec 9>"$LOCK_FILE"
flock -n 9 || die "another release is already running"

OWNER=$(stat -c %U "$APP_DIR")
[ "$OWNER" != root ] || die "$APP_DIR is owned by root; builds must not run as root"
OWNER_HOME=$(getent passwd "$OWNER" | cut -d: -f6)

# Run a command as the checkout owner with a clean environment.
as_owner() {
  runuser -u "$OWNER" -- env -i HOME="$OWNER_HOME" PATH=/usr/bin:/bin LANG=C.UTF-8 "$@"
}
git_app() { as_owner git -C "$APP_DIR" "$@"; }

health_ok() {
  local i
  for i in $(seq 1 20); do
    if curl -fsS -m 3 "$HEALTH_URL" 2>/dev/null | grep -q '"ok":true'; then
      return 0
    fi
    sleep 1
  done
  return 1
}

build() {
  as_owner bash -c "cd '$APP_DIR' && npm ci --no-audit --no-fund && npm run build" &&
    as_owner bash -c "cd '$APP_DIR/server' && npm ci --no-audit --no-fund && npm run build"
}

# --- Check the checkout -------------------------------------------------------

current_branch=$(git_app rev-parse --abbrev-ref HEAD)
[ "$current_branch" = "$BRANCH" ] || die "checkout is on '$current_branch', expected '$BRANCH'"
[ -z "$(git_app status --porcelain --untracked-files=no)" ] ||
  die "checkout has local changes to tracked files; resolve them by hand first"

git_app fetch --quiet origin "$BRANCH"
OLD=$(git_app rev-parse HEAD)
NEW=$(git_app rev-parse "origin/$BRANCH")

if [ "$OLD" = "$NEW" ]; then
  log "already at $(git_app log -1 --format='%h %s' "$OLD"); nothing to release"
  if health_ok; then log "health check ok"; exit 0; fi
  die "nothing to release, but the health check at $HEALTH_URL fails"
fi

git_app merge-base --is-ancestor "$OLD" "$NEW" ||
  die "origin/$BRANCH is not a fast-forward of the deployed commit"

log "release ${OLD:0:7} -> ${NEW:0:7}:"
git_app log --format='  %h %s' "$OLD..$NEW"

new_migrations=$(git_app diff --name-only --diff-filter=A "$OLD" "$NEW" -- server/migrations/)
if [ -n "$new_migrations" ]; then
  log "this release adds migrations:"
  echo "$new_migrations" | sed 's/^/  /'
  die "migrations are applied by the operator; release this one by hand (deploy/DEPLOY.md)"
fi

if [ "$DRY_RUN" -eq 1 ]; then
  log "dry run: nothing changed"
  exit 0
fi

# --- Release -------------------------------------------------------------------

rollback() {
  log "rolling back to ${OLD:0:7}"
  git_app reset --quiet --hard "$OLD"
  if build && systemctl restart "$SERVICE" && health_ok; then
    log "rollback done; ${OLD:0:7} is live again"
  else
    log "ROLLBACK FAILED; the site needs manual attention"
  fi
  exit 1
}

git_app merge --quiet --ff-only "$NEW"

log "building"
build || { log "build failed"; rollback; }

log "restarting $SERVICE"
systemctl restart "$SERVICE" || { log "restart failed"; rollback; }

if health_ok; then
  log "released ${NEW:0:7}; health check ok"
else
  log "health check failed after restart"
  rollback
fi
