#!/usr/bin/env bash
# Exercise the release image using isolated data and a disposable auth secret.
set -euo pipefail

image="${1:?Usage: bash scripts/smoke-image.sh IMAGE}"
volume="$(docker volume create)"
container=""
cleanup() {
  if [[ -n "$container" ]]; then
    docker rm -f "$container" >/dev/null
  fi
  docker volume rm "$volume" >/dev/null
}
trap cleanup EXIT

docker run --rm --volume "$volume:/data" "$image" sh -ec '
  test "$(id -u)" -ne 0
  test "$(stat -c "%u:%a" /data)" = "$(id -u):700"
  test ! -e /data/atlas.sqlite
  for tool in npm npx corepack yarn yarnpkg; do
    if command -v "$tool" >/dev/null; then exit 1; fi
  done
  node -e "const db = new (require(\"better-sqlite3\"))(\":memory:\"); if (db.prepare(\"SELECT 1 AS ok\").get().ok !== 1) process.exit(1); db.close();"
'
docker run --rm --volume "$volume:/data" --env DATABASE_PATH=/data/atlas.sqlite \
  "$image" node scripts/migrate-db.mjs

# Allocate a private ephemeral host port. Use an explicit Origin for auth writes.
export BETTER_AUTH_SECRET="$(openssl rand -hex 32)"
origin="http://localhost"
container="$(docker run --detach --volume "$volume:/data" --publish 127.0.0.1::3000 \
  --env DATABASE_PATH=/data/atlas.sqlite --env BETTER_AUTH_SECRET \
  --env "BETTER_AUTH_URL=$origin" "$image")"
host="$(docker port "$container" 3000/tcp)"
base="http://$host"
ready=false
for ((attempt = 0; attempt < 30; attempt++)); do
  if [[ "$(curl --noproxy '*' --fail --silent --max-time 2 "$base/api/auth/get-session")" == null ]]; then
    ready=true
    break
  fi
  sleep 1
done
if [[ "$ready" != true ]]; then
  docker logs "$container" >&2
  exit 1
fi
curl --noproxy '*' --fail --silent --show-error --max-time 10 "$base/" >/dev/null
status="$(curl --noproxy '*' --silent --show-error --max-time 10 -o /dev/null -w '%{http_code}' \
  -H "Origin: $origin" -H 'Content-Type: application/json' \
  --data '{"email":"smoke@example.test","name":"Smoke Test","password":"Disposable smoke test password"}' \
  "$base/api/auth/sign-up/email")"
[[ "$status" == 204 ]]
echo "Production image serves the app and can register an account using the migrated SQLite database."
