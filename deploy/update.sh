#!/usr/bin/env bash
# Deploy the latest main. Run as the techsara user from /srv/techsara-event.
set -euo pipefail
git pull --ff-only
npm ci
npm run db:migrate
npm run build
sudo systemctl restart techsara-web techsara-worker
for _ in $(seq 1 30); do
  if curl -fsS http://127.0.0.1:3000/api/health >/dev/null 2>&1; then echo "Deployed."; exit 0; fi
  sleep 1
done
echo "The site did not become healthy. Check: journalctl -u techsara-web -n 80" >&2
exit 1
