#!/usr/bin/env bash
# Roll out one image on the server. Called by CI over SSH; can also be run by hand:
#   bash /opt/event/remote-deploy.sh ghcr.io/parasthind-netizen/tshirt:sha-abc1234
# Optional env: GHCR_USER, GHCR_TOKEN (to pull a private image).
# Steps: pull -> back up DB -> migrate -> start -> wait for health -> roll back on failure -> prune.
set -euo pipefail

IMAGE="${1:?usage: remote-deploy.sh <image>}"
DIR=/opt/event
cd "$DIR"
[ -f .env ] || { echo "Missing $DIR/.env" >&2; exit 1; }

# Two copies of the website need a server with 4 GB or more.
MEMORY=$(awk '/^MemTotal/ {print int($2 / 1024)}' /proc/meminfo)
WEB_COPIES=$([ "$MEMORY" -ge 3500 ] && echo 2 || echo 1)

compose() { sudo IMAGE="$IMAGE" WEB_COPIES="$WEB_COPIES" docker compose --env-file .env -f docker-compose.yml "$@"; }

if [ -n "${GHCR_TOKEN:-}" ]; then
  echo "$GHCR_TOKEN" | sudo docker login ghcr.io -u "${GHCR_USER:-github}" --password-stdin >/dev/null
fi

PREVIOUS="$(cat .current-image 2>/dev/null || true)"
echo "Deploying $IMAGE (previous: ${PREVIOUS:-none})"
compose pull --quiet web
sudo docker pull --quiet postgres:18-alpine >/dev/null
sudo docker pull --quiet cloudflare/cloudflared:2025.11.1 >/dev/null

# Back up the database before migrations touch it. Keeps the last 10.
compose up -d db
for _ in $(seq 1 30); do compose exec -T db pg_isready -q && break; sleep 2; done
mkdir -p backups
set -a; . ./.env; set +a
if compose exec -T db psql -U "${POSTGRES_USER:-techsara}" -d "${POSTGRES_DB:-techsara_event}" -tAc 'SELECT 1' >/dev/null 2>&1; then
  stamp=$(date -u +%Y%m%dT%H%M%SZ)
  compose exec -T db pg_dump -U "${POSTGRES_USER:-techsara}" -d "${POSTGRES_DB:-techsara_event}" -Fc > "backups/db-$stamp.dump"
  ls -1t backups/db-*.dump | tail -n +11 | xargs -r rm -f
  echo "Backup: backups/db-$stamp.dump"
fi

healthy() {
  for _ in $(seq 1 60); do
    ready=0
    for i in $(seq 1 "$WEB_COPIES"); do
      state=$(sudo docker inspect -f '{{.State.Health.Status}}' "event-web-$i" 2>/dev/null || echo starting)
      [ "$state" = healthy ] && ready=$((ready + 1))
    done
    [ "$ready" = "$WEB_COPIES" ] && return 0
    sleep 3
  done
  return 1
}

if compose up -d --remove-orphans && healthy; then
  echo "$IMAGE" > .current-image
  sudo docker image prune -af >/dev/null || true
  compose ps
  echo "Deployed $IMAGE"
  # GitHub shows this line on the summary page of the run.
  echo "::notice title=Server::$(nproc) cores, $MEMORY MB memory, $(df -h --output=avail,size "$DIR" | awk 'NR==2 {print $1 " free of " $2}') disk, $WEB_COPIES copies of the website"
  exit 0
fi

echo "New release is not healthy. Recent logs:" >&2
compose logs --tail 80 migrate web worker >&2 || true
if [ -n "$PREVIOUS" ] && [ "$PREVIOUS" != "$IMAGE" ]; then
  echo "Rolling back to $PREVIOUS" >&2
  IMAGE="$PREVIOUS"
  compose up -d --remove-orphans web worker || true
fi
exit 1
