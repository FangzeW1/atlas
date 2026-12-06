# ATLAS production deployment

This runbook assumes an Ubuntu Linux/amd64 host with Docker Engine 29.9.1,
Compose 5.6.0, and an existing Traefik 3.6.25 instance. Use the production
Compose file for one public ATLAS instance on the shared host.
Discovery is public over HTTPS. Better Auth handles account registration and
sign-in, and a valid account session is required to access private saves.

## Release and registry access

The [production image workflow](../.github/workflows/production-image.yml)
runs on GitHub-hosted Ubuntu. Pull requests and pushes to `main` run the
existing checks, build for Linux/amd64, smoke-test with disposable SQLite
data, and scan the image for high and critical vulnerability and secret
findings. A failed scan blocks publishing. On `main`, a separate job with
package-write permission publishes the exact tested image using the workflow
token. The `sha-<full-commit>` tag links it to the commit. The release job keeps
an existing commit tag on reruns and prints the digest reference in its
summary. Use that `ghcr.io/...@sha256:...` reference for deploys and rollbacks.
Confirm the repository can write to its GHCR package if it already exists.

For a private package, use a deploy account with package read access and a
classic GitHub PAT with `read:packages`, authorized for the organization if
required. Run the login as the same user that will run Compose. Use a
credential helper or protect that user's Docker config. For a public
package, anonymous pulls are sufficient.

```bash
read -rsp 'GHCR read token: ' ghcr_token
printf '\n'
printf '%s' "$ghcr_token" | docker login ghcr.io --username YOUR_GHCR_USER --password-stdin
unset ghcr_token
```

## Confirm the existing proxy settings

Confirm these settings with the proxy operator before starting the production
service. Compose adds ATLAS Docker labels only. Static proxy settings remain
owned by the existing deployment.

- Have the proxy operator create a dedicated external bridge, default
  `atlas-review-proxy`, and attach the existing Traefik instance to it in
  its persistent deployment configuration. Keep Traefik on its existing
  networks for other apps. Only ATLAS and Traefik may join the ATLAS bridge.
  Keep ATLAS off `is373-practical-test_default` and other shared networks.
  The backend publishes no host port. Verify network membership and Docker
  provider discovery when validating a release.
- Set `TRAEFIK_HTTP_ENTRYPOINT` and `TRAEFIK_HTTPS_ENTRYPOINT` to the existing
  HTTP and HTTPS entrypoint names and `TRAEFIK_CERT_RESOLVER` to the existing
  ACME resolver name. Verify its challenge prerequisites, certificate
  storage, and public DNS independently. The HTTP router redirects this host
  to HTTPS using `noop@internal` as its service, so HTTP cannot serve ATLAS
  even if redirect handling is skipped. An existing entrypoint-wide
  redirect can handle it first.
  Confirm the proposed hostname `atlas.fwang-is373.lol` has no conflicting
  router and the certificate covers it. Inspect the effective Traefik routes
  for any additional HTTP or TCP router pointing to ATLAS by hostname, IP,
  or service, and remove any such route before serving traffic.
- The rate limiter keys on the connection's remote address and aggregates
  IPv6 by /64. Keep `forwardedHeaders.insecure` and `proxyProtocol.insecure`
  disabled. If an upstream proxy obscures the client IP, require a verified
  way to preserve the actual address, such as PROXY protocol accepted only
  from known upstream CIDRs. Setting `forwardedHeaders.trustedIPs` alone does
  not make this limiter use `X-Forwarded-For`. Verify the observed client
  address before public exposure.
- Check the effective entrypoint `transport.respondingTimeouts`.
  `readTimeout` must be finite to bound slow bodies. `writeTimeout`, when
  enabled, should allow around 75 seconds, including request processing and
  response writes. Check any upstream deadline and backend
  `forwardingTimeouts.responseHeaderTimeout` as well. The analysis route can
  spend up to 55 seconds on sequential upstream calls and the browser allows
  65 seconds. Review shared timeout changes with the operator because they
  can affect other applications.
- HTTPS keeps the public host and browser Origin intact. Keep any shared
  cache or response rewriting middleware away from auth and saved responses.
  The general ATLAS router has no buffering middleware, so Next.js can
  stream normally. Higher-priority POST routers apply isolated limits:
  credential signup/sign-in share a 4/minute rate and burst of 4 per client,
  with a 4,096-byte body limit. Analysis allows 2/minute and burst 2 per
  client, with a 12,000-byte limit. The existing in-process limits still
  apply. Traefik returns 413 for an oversized body and 429 when the edge
  bucket is exhausted.

References for [Traefik 3.6 entrypoints](https://doc.traefik.io/traefik/v3.6/reference/install-configuration/entrypoints/),
[Docker labels](https://doc.traefik.io/traefik/v3.6/reference/routing-configuration/other-providers/docker/),
[router rules and priority](https://doc.traefik.io/traefik/v3.6/reference/routing-configuration/http/routing/rules-and-priority/),
[certificate resolvers](https://doc.traefik.io/traefik/v3.6/reference/install-configuration/tls/certificate-resolvers/overview/),
[rate limiting](https://doc.traefik.io/traefik/v3.6/reference/routing-configuration/http/middlewares/ratelimit/),
and [body limits](https://doc.traefik.io/traefik/v3.6/reference/routing-configuration/http/middlewares/buffering/).

## Historical reviewer pilot

The invited-reviewer pilot used Traefik Basic Auth in front of the entire app,
with bcrypt reviewer credentials stored separately from ATLAS accounts.
The [legacy middleware file](traefik-reviewer-auth.yaml) is retained as a
record of that setup. The public Compose routers no longer reference
`atlas-invited-reviewers@file`.

The file is a candidate for retirement once the proxy operator confirms that
no active router, middleware chain, or rollback configuration on the shared
Traefik instance depends on it or its credentials file. Keep both files
pending that confirmation. The dedicated `atlas-review-proxy` network still
carries public ATLAS traffic and keeps its existing name.

## Image scan evidence

The earlier Debian-based pilot assessment recorded 16 HIGH and one CRITICAL
package findings. That assessment covered the Debian pilot image. The pilot
kept the public release gate in place and required explicit operator approval
for any transfer of a blocked image.

[PR #10](https://github.com/FangzeW1/atlas/pull/10) switched the runtime image
to Node.js 22 Alpine and reports zero findings in its local Trivy HIGH/CRITICAL
and secret scan. The [main-branch release run for commit `58e53e5`](https://github.com/FangzeW1/atlas/actions/runs/47583351288)
also passed the configured Trivy scan and published the tested image to GHCR.
That result applies to the image tested by that run and its scan scope. Record
the deployed digest and match it to the corresponding scan before attributing
a result to production. Keep the release gate in place for future images.

## Prepare and deploy manually

Keep the runtime environment file outside the checkout and readable only by
the deploy user. Copy the template once and fill in its settings in an
editor. Generate a stable `BETTER_AUTH_SECRET` with `openssl rand -hex 32`
and store it separately from the database backups. Keep it across releases.
Set both Groq values if analysis should be available. Otherwise analysis
returns 503. Compose derives `BETTER_AUTH_URL` from the configured hostname.
Keep the settings out of shell exports that could override the env file.
Use `config --quiet` because unfiltered Compose configuration can print
runtime credentials.

```bash
umask 077
mkdir -p "$HOME/.config/atlas"
cp -n deploy/production.env.example "$HOME/.config/atlas/production.env"
chmod 600 "$HOME/.config/atlas/production.env"
# Edit the file before continuing.
atlas() {
  docker compose --env-file "$HOME/.config/atlas/production.env" \
    -f compose.production.yaml "$@"
}
atlas config --quiet
atlas config --images | sort -u
docker network inspect atlas-review-proxy --format '{{.Name}}'
# Create the external volume once. Use the name from production.env if customized.
docker volume create atlas-production-data
atlas pull app
atlas run --rm --no-deps maintenance &&
atlas up -d --no-build --pull never app
```

Confirm that the rendered image is the digest reference from the release.
Use the selected network name in the inspection if customized. Use a local
Docker volume with the same app UID for maintenance and runtime. The image
initializes an empty volume with mode 0700. The maintenance service has no
network and runs pending migrations explicitly. Keep only one app container
on this volume. The external volume is managed separately from Compose.

For upgrades, record the old image digest, pull the new image, stop the app,
and take the pre-migration backup below. Then run maintenance and start the
new release. A failed migration leaves the app stopped so its output and the
database can be checked before reopening traffic.

## Backup and rollback

Take regular consistent backups and keep protected, encrypted copies off the
droplet. This offline example also serves as the pre-migration backup.
It assumes the currently deployed image is present locally. On an upgrade,
keep the old digest available and confirm the volume contains the expected
database before switching releases.

```bash
umask 077
backup_dir="$(mktemp -d)"
atlas stop app &&
atlas run --rm --no-deps -T maintenance sh -ec \
  'test -s "$DATABASE_PATH" &&
   test ! -e "$DATABASE_PATH-wal" &&
   test ! -e "$DATABASE_PATH-journal" &&
   cat "$DATABASE_PATH"' > "$backup_dir/atlas.sqlite"
```

Confirm the command succeeded and the file is nonempty. This offline copy
requires a clean stop with no other SQLite users. If journal or WAL sidecars
are still present, restart the current release and use the online-backup procedure in the
[local container guide](../README.md#back-up-sqlite) instead, substituting
`atlas` for `docker compose`. Never copy only the main file from a live
database. Restart the existing app after a routine backup. For an upgrade
leave it stopped until migration completes.

For a compatible schema, set `ATLAS_IMAGE` back to the previous digest and
recreate the app. If the previous release requires the pre-migration schema,
restore into a new volume while the app is stopped. Keep the newer volume
available in case it contains writes made after the backup. Copying a backup
into service rolls back data to the time of that backup.

```bash
atlas stop app
# Use an unused name, then create it explicitly.
restore_volume=atlas-restore-YYYYMMDD-HHMM
docker volume create "$restore_volume"
ATLAS_DATA_VOLUME="$restore_volume" atlas run --rm --no-deps -T maintenance sh -ec \
  'umask 077; set -C; cat > "$DATABASE_PATH"' < "$backup_dir/atlas.sqlite" &&
ATLAS_DATA_VOLUME="$restore_volume" atlas run --rm --no-deps -T maintenance node -e '
  const Database = require("better-sqlite3");
  const db = new Database(process.env.DATABASE_PATH, { readonly: true, fileMustExist: true });
  const result = db.pragma("integrity_check", { simple: true });
  db.close();
  if (result !== "ok") throw new Error(result);
  console.log("SQLite integrity check passed");
'
```

Set `ATLAS_DATA_VOLUME` to the verified restore volume in the environment
file. Select the matching image digest, retain the auth secret, and run that
release's explicit migration followed by startup. Verify account sign-in
and saved records. A failed or interrupted restore should be retried with a
fresh volume.

## Verify on the target host

- Confirm HTTP redirects to the canonical HTTPS URL and TLS validates with
  normal certificate checks. Confirm Docker published no ATLAS port and
  Traefik logs show the expected router, service, and client address.
- In a clean browser session, verify the homepage, static assets, and
  discovery load over HTTPS without reviewer credentials or an ATLAS account.
  Verify `GET /api/auth/get-session` returns 200 with `null`, and
  `GET /api/saved-opportunities` returns 403 with `sign_in_required` and no
  HTTP authentication challenge. Confirm alternate hosts cannot reach ATLAS
  and containers on other apps' networks cannot reach the backend directly.
- With disposable ATLAS accounts during release validation, verify signup,
  sign-in, sign-out, and per-account isolation for saved opportunities. Check
  Secure, HttpOnly, and SameSite cookies and private no-store session and
  saved responses. Submit a write with a disallowed Origin and expect 403.
- During a controlled validation window, check 413 on oversized credential
  and analysis POSTs and 429 after exceeding each edge bucket. Vary
  caller-supplied `X-Forwarded-For` from the same connection and verify the
  bucket does not reset. Confirm a different real client address has a
  separate bucket. If Groq is configured, exercise a legitimate analysis
  and check discovery and normal page navigation.
- Record baseline memory, swap activity, and latency for existing services.
  Repeat under public page loads, overlapping discovery, two credential
  requests, and two analyses where enabled. Check `docker stats --no-stream`, `free -m`,
  `vmstat 1`, container restarts, OOM events, disk space, and latency for ATLAS
  and neighboring services. The starting limits are 320 MiB RAM, 448 MiB
  combined RAM/swap, 0.75 CPU, and 128 processes. These are caps, not
  reservations or measured requirements. Compare against the approximately
  500 MiB idle headroom and watch for sustained swap I/O, throttling, or
  regressions in the other apps. If acceptable headroom cannot be shown,
  use a larger host before opening traffic.

## Current limitations

Discovery covers selected Lever employer boards. Application-page checks
provide evidence, and the employer is the source for current hiring status.
AI analysis can be inaccurate, and saved snapshots can become stale. ATLAS
has no email ownership verification or password recovery. Production runs a
single instance with local SQLite and limited CPU and memory on a shared host.
