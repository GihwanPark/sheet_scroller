#!/usr/bin/env bash
set -euo pipefail

image=$1
stage=$2
cd /opt/sheet-scroller

exec 9>.deploy.lock
flock -w 180 9

api_host=$(sed -n 's/^API_HOST=//p' .env)
test -n "$api_host"

for file in .env compose.yaml Caddyfile; do
  cp -p "$file" "$stage/previous-${file#.}"
done

sed "s|^BACKEND_IMAGE=.*$|BACKEND_IMAGE=$image|" .env > "$stage/env"

roll_back() {
  local status=$?
  if (( status == 0 )); then return; fi
  echo "Deployment failed. Restoring the previous configuration." >&2
  set +e
  for file in .env compose.yaml Caddyfile; do
    cat "$stage/previous-${file#.}" > "$file"
  done
  docker compose up -d --wait --wait-timeout 120
  docker compose exec -T caddy caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile
}
trap roll_back EXIT

cat "$stage/env" > .env
cat "$stage/compose.yaml" > compose.yaml
cat "$stage/Caddyfile" > Caddyfile
docker compose config --quiet
docker compose run --rm --no-deps caddy caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
docker compose pull backend
docker compose up -d --wait --wait-timeout 120
docker compose exec -T caddy caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile
curl --fail --silent --show-error --retry 5 --retry-all-errors --max-time 5 \
  --connect-to "$api_host:443:127.0.0.1:443" "https://$api_host/api/health" \
  | grep -Fx '{"status":"ok"}'
printf '\nDeployed %s\n' "$image"
