This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Opportunity analysis

The on-demand `POST /api/opportunities/analyze` endpoint analyzes one current
Lever listing. It retrieves the listing from its registered employer board and
does not accept job descriptions from the caller. The temporary profile is
used for the request only and is not persisted by ATLAS. It is sent to Groq for
analysis and is subject to Groq's data handling policies.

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

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.

## Local accounts

Use Node.js 22 and run `npm ci`. Copy `.env.example` to `.env.local` if you
don't already have one. Otherwise add the account settings from the example to
your existing file. Set `BETTER_AUTH_SECRET` to the output of
`openssl rand -hex 32`, use `BETTER_AUTH_URL=http://localhost:3000`, and set
`DATABASE_PATH=./data/atlas.sqlite`. Set the URL to the exact browser origin,
without a trailing slash. Leave any existing Groq settings in place.

Run `npm run db:migrate` and then `npm run dev`. Open **Account** from the
header. Register with a name, email, and a password of 15 to 128 characters,
then sign in. To avoid revealing registered emails in the signup response,
registration and sign-in are separate steps. The sign-in error is generic.
Email ownership is unverified, and password recovery is unavailable in this
phase.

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

## Saved opportunities

Run `npm run db:migrate` to apply migration `002-saved-opportunities.sql`.
Sign in, use **Save opportunity** on a discovery card, then open **Saved** in
the header to review or remove it. Discovery still works while signed out.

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
