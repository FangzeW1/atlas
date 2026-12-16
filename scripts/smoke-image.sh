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

# Exercise the actual deployed PDF import route without relying on Groq.
BASE="$base" ORIGIN="$origin" node --input-type=module <<'NODE'
import assert from "node:assert/strict";
const text = "Skills: Python and SQL. Developed web applications using Docker and JavaScript.";
const stream = "BT /F1 12 Tf 40 700 Td (" + text + ") Tj ET";
const objects = [
  "<< /Type /Catalog /Pages 2 0 R >>",
  "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
  "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
  "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  "<< /Length " + Buffer.byteLength(stream) + " >>\nstream\n" + stream + "\nendstream",
];
let pdf = "%PDF-1.4\n";
const offsets = [];
for (const [i, object] of objects.entries()) {
  offsets.push(Buffer.byteLength(pdf));
  pdf += (i + 1) + " 0 obj\n" + object + "\nendobj\n";
}
const xref = Buffer.byteLength(pdf);
pdf += "xref\n0 6\n0000000000 65535 f \n" + offsets.map(n => String(n).padStart(10, "0") + " 00000 n \n").join("") +
  "trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n" + xref + "\n%%EOF\n";
const form = new FormData();
form.set("file", new File([pdf], "smoke.pdf", { type: "application/pdf" }));
const response = await fetch(process.env.BASE + "/api/resume-import", {
  method: "POST", headers: { Origin: process.env.ORIGIN }, body: form, signal: AbortSignal.timeout(20_000)
});
const data = await response.json();
assert.equal(response.status, 200, JSON.stringify(data));
assert.equal(data.method, "basic");
assert.ok(data.extraction.skills.some(item => item.value === "Python"));
console.log("Production PDF import and basic extraction passed.");
NODE
