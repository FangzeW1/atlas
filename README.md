# ATLAS — Opportunity Discovery and Analysis

ATLAS helps people discover employers they did not know to search for.
Explore the work you want to do across industries, then inspect current
opportunities, check application-page evidence, understand career relevance,
and save interesting listings privately.

**[Launch ATLAS](https://atlas.fwang-is373.lol/)**

**[Read the ATLAS portfolio case study](CASE-STUDY.md)**

## Core workflow

| Feature | Description |
| --- | --- |
| Discover | Explore registered employers across industries through Lever, Greenhouse, and Ashby job boards, with practical filters and optional resume/profile-based relevance ranking. |
| Verify | Check application-page availability and inspect supporting evidence. |
| Analyze | Receive personalized, evidence-grounded AI analysis based on an optional career profile. |
| Import resume | Extract supported skills, education, experience and optional suggested career interests from a PDF, DOCX or pasted text, then automatically fill editable profile fields with explicit consent. |
| Save | Create an account to privately save listings and a career profile, including autosaving edits and profile deletion. |

ATLAS separates AI-generated analysis from independently checked availability
and deadline evidence. It is intended to support career exploration rather
than make employment decisions on behalf of the user.

## Peer review guide

Reviewers are encouraged to try the live application and explore the
following workflows:

1. Browse and filter available opportunities.
2. Verify a listing and inspect its availability evidence.
3. Enter a sample career profile and request an opportunity analysis.
4. Register a test account, sign in, and save an opportunity.
5. Revisit the saved list and test removing an opportunity.
6. Explore the application on desktop and mobile.

Please use fictional or non-sensitive information when testing.
Email ownership verification and password recovery are not yet supported.

Feedback is especially welcome regarding usability, accessibility,
clarity of evidence, relevance of AI analysis, and unexpected behavior.

Submit feedback through the
[GitHub Issues page](https://github.com/FangzeW1/atlas/issues).

## Technology and architecture

| Component | Responsibility |
| --- | --- |
| Next.js and TypeScript | Web interface and server-side API endpoints |
| Lever, Greenhouse, and Ashby | Public, employer-hosted recruitment board data |
| Groq | On-demand AI opportunity analysis |
| Better Auth | Account authentication and session management |
| SQLite | Persistent accounts, sessions, private saved opportunities, and signed-in career profiles |
| Docker and GHCR | Containerized application and release distribution |
| GitHub Actions | Automated verification, security scanning, and image publishing |
| DigitalOcean and Traefik | Production hosting, HTTPS, and reverse-proxy protections |

The application runs as a single production instance. Application
credentials remain server-side, and the database is stored on a private,
persistent volume.

## Public access and limitations

[ATLAS](https://atlas.fwang-is373.lol/) is publicly available over HTTPS.
Visitors can browse and filter opportunities and request availability checks
without an account. Better Auth handles account registration, sign-in, and
sessions. Saved opportunities are private to the signed-in account.

- Discovery covers a deliberately selected registry of employer-hosted Lever, Greenhouse, and Ashby boards; coverage is not exhaustive, and individual source boards may fail independently.
- Application-page checks provide availability evidence. Confirm that the
  employer is still hiring before relying on a listing.
- Optional AI analysis can be inaccurate. Confirm role requirements and
  eligibility with the employer.
- Saved listings are snapshots and can become stale.
- Email ownership verification and password recovery are unavailable.
- Production runs one app instance on a shared host with limited resources.
  In-process limits and SQLite storage apply to that single instance.

## Opportunity analysis

The on-demand `POST /api/opportunities/analyze` endpoint analyzes one current
listing from a registered Lever, Greenhouse, or Ashby employer board. It
retrieves the listing from the provider and does not accept job descriptions
from the caller. Signed-out profiles are temporary; signed-in users may choose
to persist a career profile in their private SQLite account data. Profile
details are sent to Groq only on explicit analysis requests and are subject to
Groq's data handling policies.

Copy `.env.example` to `.env.local` and set `GROQ_API_KEY` and `GROQ_MODEL` to
your Groq credentials and model. Restart the development server after changing
environment variables.

Example request:

```bash
curl -X POST http://localhost:3000/api/opportunities/analyze \
  -H "Content-Type: application/json" \
  -d '{
    "sourceProvider": "lever",
    "employer": "Duetti",
    "sourceId": "replace-with-a-current-listing-id",
    "profile": {
      "careerInterests": "Data engineering and analytics",
      "skills": ["SQL", "Python"],
      "experience": "Built reporting pipelines",
      "education": "BSc in Computer Science"
    }
  }'
```

The response keeps validated AI analysis separate from deterministic deadline
evidence and application-page availability verification. Availability checks
are made only for the requested listing. The temporary limiter allows up to
two concurrent analyses and ten accepted analyses per minute per server
process; it is not shared across multiple server instances. Run the tests with
`npm test`.

## Local development and accounts

Use Node.js 22 and run `npm ci`. Copy `.env.example` to `.env.local` if you
don't already have one. Otherwise add the account settings from the example to
your existing file. Set `BETTER_AUTH_SECRET` to the output of
`openssl rand -hex 32`, use `BETTER_AUTH_URL=http://localhost:3000`, and set
`DATABASE_PATH=./data/atlas.sqlite`. Set the URL to the exact browser origin,
without a trailing slash. Leave any existing Groq settings in place.

Run `npm run db:migrate` (including the career-profile migration) and then
`npm run dev`. Open **Account** from the
header. Register with a name, email, and a password of 15 to 128 characters,
then sign in. To avoid revealing registered emails in the signup response,
registration and sign-in are separate steps. The sign-in error is generic.
Email ownership is unverified, and password recovery is unavailable in this
phase. Signed-out profile edits stay in page memory; signed-in edits autosave
to the account after a short debounce. Deleting a saved career profile
requires confirmation and uses versioned writes to reject stale requests.

### Schema and migrations

`db/migrations/001-auth.sql` was generated with Better Auth 1.7.29 using:

```bash
npx --yes auth@1.7.29 generate --config scripts/auth-schema.ts --output db/migrations/001-auth.sql --yes
```

Use this command to reproduce the initial schema in an empty output location.
For upgrades, review the generated schema against the applied migrations and
add a new numbered SQL migration. Run `npm run db:migrate` before starting the
app. It applies pending files transactionally, records each filename, and can
be rerun. Migrations are never applied as part of build or startup. Back up the
database before upgrades and keep migrations after they're applied.

### Security and deployment

- Better Auth stores scrypt password hashes and database-backed sessions.
  A session expires seven days after sign-in and is revoked on sign-out.
  Session cookie caching is disabled. HTTPS uses Secure, HttpOnly, SameSite=Lax
  cookies. Plain HTTP is allowed for loopback development only. Keep the
  auth secret stable across restarts and out of source control.
- The account route exposes only signup, sign-in, sign-out, current-user
  lookup, and display-name updates. Writes require JSON and the exact
  configured Origin. Better Auth still checks the session and its origin
  protections. Account responses are private and uncached. The client
  rechecks on page entry, browser focus, and back/forward restoration.
- The app ignores client IP forwarding headers. Across signup and sign-in,
  each Node process allows 20 credential attempts per minute and at most two
  credential requests at a time. These limits reset on restart and callers
  share the same allowance. Before exposing signup publicly, require a TLS
  reverse proxy with per-client rate limits on both credential endpoints,
  body-size and request time limits, and no caching for `/api/auth/*`.
  Derive client addresses at the proxy from trusted connections. Keep the
  app listener private so requests cannot bypass those controls.
- Deploy on Node.js 22 with the native SQLite addon built or installed for the
  target OS and architecture. Put `DATABASE_PATH` on a persistent, private
  local volume writable by the app UID. Back up SQLite using a consistent
  database backup and test restore. Run one app process initially and measure
  peak memory under concurrent sign-ins before using a 1 GB host.

Account API authentication denials return 403 without an HTTP authentication
challenge. A missing or expired session on a protected account action returns
`sign_in_required`. Incorrect sign-in credentials return `account_request_failed`.
A signed-out session lookup returns 200 with `null`.

## Saved opportunities

Run `npm run db:migrate` to apply migration `002-saved-opportunities.sql`.
Sign in, use **Save opportunity** on a discovery card, then open **Saved** in
the header to review or remove it. Discovery still works while signed out.
The saved list checks `/api/auth/get-session` before fetching private data.
`/api/saved-opportunities` returns 403 with `sign_in_required` for a missing or
expired session and 403 with `invalid_origin` for a write from a disallowed
origin. These denials come from ATLAS and carry no HTTP authentication
challenge.

ATLAS saves listing details from the registered employer board. A saved
snapshot can remain visible after the employer removes the original posting,
and you can remove it without contacting the board. Saves belong to the
signed-in account and persist in the same SQLite database as the account.

To switch accounts in the same browser, sign out before signing in again.
Signing out revokes that session and leaves sessions on other devices active.
The app serializes sign-in and sign-out across tabs where Web Locks is
available. The server rejects sign-in requests that already carry a live
session. Simultaneous cookie-free requests without the browser lock are
indistinguishable from sign-ins on separate devices.

## Local production container

Run these commands in Bash from the repository root with a working Docker
CLI and Compose plugin. In WSL, use Docker Desktop's WSL integration.
Choose a dedicated Compose project name, a free loopback port, and a
disposable secret. Use the same `localhost` URL in your browser so it matches
the configured auth origin.

```bash
export COMPOSE_PROJECT_NAME=atlas-phase7b1
export COMPOSE_DISABLE_ENV_FILE=1
export ATLAS_TEST_PORT=3000
export BETTER_AUTH_SECRET="$(openssl rand -hex 32)"
unset GROQ_API_KEY GROQ_MODEL

docker compose build --pull app &&
docker compose run --rm --no-deps app node scripts/migrate-db.mjs &&
docker compose up -d --no-build app
curl --fail --silent --show-error "http://localhost:$ATLAS_TEST_PORT/api/auth/get-session"
```

The session probe should return `null` when signed out. Keep the same secret
for the life of this test deployment and its restores. Compose injects the
settings into the running container. If testing analysis, supply disposable
`GROQ_API_KEY` and `GROQ_MODEL` at runtime. The build needs neither application
credentials nor a database.

The image runs `next start` on Node.js 22 as the `node` user. The runtime
image uses Node directly for migrations. SQLite uses
`/data/atlas.sqlite` in a private volume. For a new release, back up the old
database, stop the app, build the release image, run the one-off migration,
then start the app. The migration is safe to rerun. To check persistence,
register a disposable account, run
`docker compose up -d --no-build --force-recreate app`, and sign in again.
`docker compose down` stops the project and retains the volume.

### Back up SQLite

With the app running, create an online SQLite backup and copy it into a private
host directory. Keep the backup outside the build context and protect it as
account data. Keep the deployment secret separately.

```bash
umask 077
backup_dir="$(mktemp -d)"
container_backup="$(docker compose exec -T app mktemp /tmp/atlas-backup.XXXXXX)"
docker compose exec -T app node -e '
  const Database = require("better-sqlite3");
  const db = new Database(process.env.DATABASE_PATH, { readonly: true, fileMustExist: true });
  db.backup(process.argv[1]).catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  }).finally(() => db.close());
' "$container_backup" &&
docker compose exec -T app cat "$container_backup" > "$backup_dir/atlas.sqlite" &&
docker compose exec -T app rm -- "$container_backup"
```

### Restore into a fresh volume

Use the same app image and auth secret. Stop the source service to free
the loopback port. Choose an unused Compose project name so the restore uses
a separate volume. The import refuses to overwrite an existing database. If
an import is interrupted, use a fresh restore project for the retry.

```bash
docker compose stop app
export COMPOSE_PROJECT_NAME=atlas-phase7b1-restore
docker compose run --rm --no-deps -T app sh -ec \
  'umask 077; set -C; cat > "$DATABASE_PATH"' < "$backup_dir/atlas.sqlite"
docker compose run --rm --no-deps app node -e '
  const Database = require("better-sqlite3");
  const db = new Database(process.env.DATABASE_PATH, { readonly: true, fileMustExist: true });
  const result = db.pragma("integrity_check", { simple: true });
  db.close();
  if (result !== "ok") throw new Error(result);
  console.log("SQLite integrity check passed");
'
docker compose run --rm --no-deps app node scripts/migrate-db.mjs &&
docker compose up -d --no-build app
```

Proceed to the next step only after the preceding command succeeds. Sign in
with the disposable account and verify any saved opportunities included in
the backup. This Compose setup is for local validation. Public deployment
requires the HTTPS and reverse-proxy controls described above.

## Production releases

See the [production deployment runbook](deploy/production.md) for GHCR
releases and manual deployment behind Traefik.


## Resume import privacy and limitations

Open **Career profile → Import resume** to upload a text-based PDF or DOCX
(maximum 1.5 MB) or paste up to 14,000 characters of resume text. Import
requires explicit consent to send redacted content to the configured Groq AI
provider. ATLAS removes common emails, telephone numbers, URLs and street
addresses before transmission, but automatic redaction is imperfect: remove
sensitive information yourself. The service does not log, persist or cache
resume files or raw text. Accepted import data is processed in memory only.

The model returns short extracted fields with verbatim resume excerpts, which
ATLAS checks server-side. Entries with unsupported evidence are rejected.
Career interests inferred from resume material are suggestions and must be
explicitly selected before application. Every result is editable; existing
nonempty profile fields are not overwritten by default. Once a user applies
imported profile fields, normal account autosaving applies to signed-in users.
Applications for signed-out visitors use temporary page-memory profiles.

Encrypted/scanned PDFs, OCR, ZIP-based legacy Word files, embedded graphics,
complex PDF font encodings and exceptionally large documents are unsupported.
If extraction fails, enter the profile manually. Resume parsing and AI output
are not guaranteed to recover all information correctly. Groq may process
redacted text under its own data-handling terms.

### Profile-based discovery

Profile matching applies automatically to every filtered list. The selected sort order breaks relevance ties. ATLAS ranks the full filtered list in the browser before pagination, using weighted exact words and phrases from skills, interests, experience and education. Title matches weigh more than description matches, and common terms weigh less. Zero-match listings remain visible; an empty or unmatched profile uses the selected sort order. Ranking does not send profile text to an AI service or change profile persistence. It is a lexical discovery aid, not a qualification or hiring-probability score. Detailed AI analysis remains a separate, opt-in action.

Discovery returns available boards within a short response budget and updates listings in the background as slower sources and optional deadline details complete. The interface indicates when results are still arriving. Resume import uses conservative exact-text extraction as a fallback if the AI service is unavailable; fallback suggestions are limited and can be edited or undone after importing.
