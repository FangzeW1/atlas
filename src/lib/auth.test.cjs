/* eslint-disable @typescript-eslint/no-require-imports */
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const { mkdtempSync, readFileSync, rmSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { test } = require("node:test");
const Database = require("better-sqlite3");
const ts = require("typescript");

require.extensions[".ts"] = (module, filename) => {
  const { outputText } = ts.transpileModule(readFileSync(filename, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  module._compile(outputText, filename);
};

const { createAuth } = require("./auth/config.ts");
const { createAccountHandler } = require("./auth/http.ts");
const origin = "https://atlas.example.test";
const credentials = { email: "student@example.test", password: "a long sample passphrase" };

function setup(context, { phase5aOnly = false } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "atlas-auth-"));
  const path = join(dir, "test.sqlite");
  const migrate = () => execFileSync(process.execPath, ["scripts/migrate-db.mjs"], {
    env: { ...process.env, DATABASE_PATH: path },
    encoding: "utf8",
  });
  const initialMigration = phase5aOnly ? "" : migrate();
  const database = new Database(path);
  database.pragma("foreign_keys = ON");
  if (phase5aOnly) {
    database.exec(readFileSync("db/migrations/001-auth.sql", "utf8"));
    database.exec("CREATE TABLE atlas_migrations (name TEXT PRIMARY KEY NOT NULL)");
    database.prepare("INSERT INTO atlas_migrations (name) VALUES (?)").run("001-auth.sql");
  }
  context.after(() => {
    if (database.open) database.close();
    rmSync(dir, { recursive: true, force: true });
  });

  const auth = createAuth(database, origin, "isolated-testing-secret-at-least-32-chars");
  const handle = createAccountHandler(auth, origin);
  function request(path, body, cookie, requestOrigin = origin, extraHeaders = {}) {
    return handle(new Request(origin + "/api/auth/" + path, {
      method: body === undefined ? "GET" : "POST",
      headers: { Origin: requestOrigin, "Content-Type": "application/json", ...(cookie && { Cookie: cookie }), ...extraHeaders },
      body: body === undefined ? undefined : JSON.stringify(body),
    }));
  }
  return { database, path, auth, request, migrate, initialMigration };
}

async function assertForbidden(response, error) {
  assert.equal(response.status, 403);
  assert.equal(response.headers.get("WWW-Authenticate"), null);
  assert.equal(response.headers.get("Cache-Control"), "private, no-store");
  assert.deepEqual(response.headers.getSetCookie(), []);
  assert.deepEqual(await response.json(), { error });
}

function sessionCookie(response) {
  assert.equal(response.status, 204);
  const cookie = response.headers.getSetCookie().find((entry) => entry.includes("session_token="));
  assert.ok(cookie);
  assert.match(cookie, /; Secure/i);
  assert.match(cookie, /; HttpOnly/i);
  assert.match(cookie, /; SameSite=Lax/i);
  return cookie.split(";")[0];
}

test("migrations are repeatable and registration does not duplicate users or expose a session", async (context) => {
  const { database, request, migrate, initialMigration } = setup(context);
  assert.match(initialMigration, /001-auth.sql/);
  assert.equal(migrate(), "");

  const invalid = await request("sign-up/email", { ...credentials, name: "Student", password: "short" });
  assert.equal(invalid.status, 400);
  const registration = await request("sign-up/email", { ...credentials, email: credentials.email.toUpperCase(), name: " Student " });
  assert.equal(registration.status, 204);
  assert.deepEqual(registration.headers.getSetCookie(), []);
  assert.equal((await request("sign-up/email", { ...credentials, name: "Different" })).status, 204);
  assert.deepEqual(database.prepare("SELECT email, name FROM user").all(), [{ email: credentials.email, name: "Student" }]);
  const stored = database.prepare("SELECT password FROM account").get().password;
  assert.ok(stored && stored !== credentials.password);
  await assertForbidden(await request("sign-in/email", { ...credentials, password: "an incorrect passphrase" }), "account_request_failed");
});

test("session reads are private, name updates require the owning session, and logout revokes its token", async (context) => {
  const { database, request } = setup(context);
  await request("sign-up/email", { ...credentials, name: "Student" });
  const second = { email: "other@example.test", password: credentials.password };
  await request("sign-up/email", { ...second, name: "Other" });
  await assertForbidden(await request("update-user", { name: "Anonymous" }), "sign_in_required");
  const signedOut = await request("get-session");
  assert.equal(signedOut.status, 200);
  assert.equal(signedOut.headers.get("WWW-Authenticate"), null);
  assert.equal(signedOut.headers.get("Cache-Control"), "private, no-store");
  assert.equal(await signedOut.json(), null);
  const firstCookie = sessionCookie(await request("sign-in/email", credentials));
  const secondCookie = sessionCookie(await request("sign-in/email", second));
  const session = await request("get-session", undefined, firstCookie);
  assert.equal(session.headers.get("Cache-Control"), "private, no-store");
  const user = await session.json();
  assert.deepEqual(user, { id: user.id, email: credentials.email, name: "Student" });
  assert.equal((await request("update-user", { name: "Foreign" }, firstCookie, "https://other.example.test")).status, 403);
  const draft = { name: "New Name", expectedUserId: user.id };
  assert.equal((await request("update-user", draft, secondCookie)).status, 409);
  assert.equal((await request("update-user", { name: "Missing identity" }, firstCookie)).status, 409);
  assert.equal((await (await request("get-session", undefined, firstCookie)).json()).name, "Student");
  assert.equal((await (await request("get-session", undefined, secondCookie)).json()).name, "Other");
  assert.equal((await request("update-user", { ...draft, id: "ignored", email: second.email }, firstCookie)).status, 204);
  assert.equal((await (await request("get-session", undefined, firstCookie)).json()).name, "New Name");
  assert.equal((await (await request("get-session", undefined, secondCookie)).json()).name, "Other");

  assert.equal((await request("sign-out", {}, firstCookie)).status, 204);
  assert.equal(await (await request("get-session", undefined, firstCookie)).json(), null);
  assert.equal(database.prepare("SELECT count(*) AS count FROM session").get().count, 1);
  database.prepare("UPDATE session SET expiresAt = ?").run(Date.now() - 60_000);
  assert.equal(await (await request("get-session", undefined, secondCookie)).json(), null);
  await assertForbidden(await request("update-user", { name: "Expired" }, secondCookie), "sign_in_required");
  assert.equal((await request("change-password", {}, secondCookie)).status, 404);
});

test("an upstream 401 after the account session check becomes a private 403 without a challenge", async () => {
  const handle = createAccountHandler({
    api: { getSession: async () => ({ user: { id: "reviewer" } }) },
    handler: async () => new Response(null, {
      status: 401,
      headers: { "WWW-Authenticate": 'Basic realm="upstream"' },
    }),
  }, origin);
  const response = await handle(new Request(origin + "/api/auth/update-user", {
    method: "POST",
    headers: { Origin: origin, "Content-Type": "application/json" },
    body: JSON.stringify({ name: "Reviewer", expectedUserId: "reviewer" }),
  }));
  await assertForbidden(response, "sign_in_required");
});

test("credential requests have a shared rate limit and bounded concurrency despite spoofed forwarding headers", async (context) => {
  const { request } = setup(context);
  const attempts = await Promise.all(Array.from({ length: 6 }, (_, index) =>
    request("sign-in/email", credentials, null, origin, { "x-forwarded-for": `192.0.2.${index}` }),
  ));
  assert.equal(attempts.filter((response) => response.status === 403).length, 2);
  assert.equal(attempts.filter((response) => response.headers.get("Retry-After") === "3").length, 4);
  for (let index = 0; index < 18; index++) {
    const response = await request("sign-in/email", credentials, null, origin, { "x-forwarded-for": `192.0.2.${index + 10}` });
    assert.equal(response.status, 403);
  }
  const limited = await request("sign-in/email", credentials);
  assert.equal(limited.status, 429);
  assert.ok(Number(limited.headers.get("Retry-After")) > 0);
});

const { createSavedOpportunitiesHandler } = require("./saved-opportunities-http.ts");
const { retrieveLeverOpportunities } = require("./lever.ts");
const savedIdentity = { sourceProvider: "lever", boardId: "duetti", sourceId: "posting-1" };
const listing = {
  id: "posting-1", text: "IT Support",
  categories: { location: "New York", allLocations: ["New York", "Remote"] },
  hostedUrl: "https://jobs.lever.co/duetti/posting-1",
  applyUrl: "https://jobs.lever.co/duetti/posting-1/apply",
};

async function savedUser(request, email) {
  const profile = { email, password: credentials.password };
  assert.equal((await request("sign-up/email", { ...profile, name: "Student" })).status, 204);
  const cookie = sessionCookie(await request("sign-in/email", profile));
  const user = await (await request("get-session", undefined, cookie)).json();
  return { cookie, id: user.id };
}

function savedRequest(handler, method, user, fields = savedIdentity, options = {}) {
  const headers = new Headers({
    Origin: origin,
    "Content-Type": "application/json",
    ...options.headers,
  });
  if (user) headers.set("Cookie", user.cookie);
  const request = new Request(origin + "/api/saved-opportunities", {
    method, headers,
    body: method === "GET" ? undefined : JSON.stringify({ expectedUserId: user?.id, ...fields }),
    signal: options.signal,
  });
  return handler(request).then((response) => {
    assert.equal(response.headers.get("cache-control"), "private, no-store");
    return response;
  });
}

test("private saves enforce session, origin, JSON and registered listing identities", async (context) => {
  const { database, auth, request } = setup(context);
  let lookedUp = 0;
  const handler = createSavedOpportunitiesHandler(database, auth, origin, async () => {
    lookedUp++;
    return { ok: true, opportunities: [] };
  });
  for (const method of ["GET", "POST", "DELETE"]) {
    await assertForbidden(await savedRequest(handler, method), "sign_in_required");
  }
  const user = await savedUser(request, "saved-validation@example.test");
  for (const method of ["POST", "DELETE"]) {
    await assertForbidden(await savedRequest(handler, method, user, savedIdentity, {
      headers: { Origin: "https://other.example.test" },
    }), "invalid_origin");
    assert.equal((await savedRequest(handler, method, user, savedIdentity, {
      headers: { "Content-Type": "text/plain" },
    })).status, 400);
    assert.equal((await savedRequest(handler, method, user, { ...savedIdentity, expectedUserId: "stale" })).status, 409);
  }
  for (const invalid of [{ boardId: "unregistered" }, { sourceProvider: "other" }, { sourceId: "../other" }]) {
    assert.equal((await savedRequest(handler, "POST", user, { ...savedIdentity, ...invalid })).status, 400);
  }
  assert.equal(lookedUp, 0);
  assert.equal((await savedRequest(handler, "POST", user)).status, 404);
  assert.equal(lookedUp, 1);
  database.prepare("UPDATE session SET expiresAt = ?").run(Date.now() - 60_000);
  for (const method of ["GET", "POST", "DELETE"]) {
    await assertForbidden(await savedRequest(handler, method, user), "sign_in_required");
  }
  assert.equal(lookedUp, 1);
});

test("saved snapshots are idempotent, owner scoped and persistent, with removal independent of the source", async (context) => {
  const { database, path, auth, request } = setup(context);
  const first = await savedUser(request, "saved-first@example.test");
  const second = await savedUser(request, "saved-second@example.test");
  const fetchMock = context.mock.method(globalThis, "fetch", async () => Response.json([listing]));
  const handler = createSavedOpportunitiesHandler(database, auth, origin);
  const supplied = {
    ...savedIdentity, title: "Fake role", employer: "Fake employer",
    sourceUrl: "https://example.test/fake", location: "Fake location", userId: second.id,
  };
  const duplicate = await Promise.all([
    savedRequest(handler, "POST", first, supplied),
    savedRequest(handler, "POST", first, supplied),
  ]);
  assert.deepEqual(duplicate.map((response) => response.status), [200, 200]);
  const [snapshot, repeated] = await Promise.all(duplicate.map((response) => response.json()));
  assert.deepEqual(repeated, snapshot);
  assert.equal(fetchMock.mock.callCount(), 1);
  assert.deepEqual(snapshot, {
    ...savedIdentity, title: "IT Support", employer: "Duetti",
    location: "New York · Remote", sourceUrl: listing.hostedUrl, applicationUrl: listing.applyUrl,
    savedAt: snapshot.savedAt,
  });
  assert.ok(Number.isFinite(Date.parse(snapshot.savedAt)));
  assert.deepEqual(await (await savedRequest(handler, "GET", second)).json(), { userId: second.id, opportunities: [] });
  assert.equal((await savedRequest(handler, "DELETE", second)).status, 204);
  assert.deepEqual(await (await savedRequest(handler, "GET", first)).json(), { userId: first.id, opportunities: [snapshot] });

  assert.equal((await request("sign-out", {}, first.cookie)).status, 204);
  const signedInAgain = sessionCookie(await request("sign-in/email", { email: "saved-first@example.test", password: credentials.password }));
  database.close();
  const reopened = new Database(path);
  reopened.pragma("foreign_keys = ON");
  context.after(() => reopened.close());
  const reopenedAuth = createAuth(reopened, origin, "isolated-testing-secret-at-least-32-chars");
  const offline = createSavedOpportunitiesHandler(reopened, reopenedAuth, origin, async () => {
    assert.fail("Removal must not resolve the source board");
  });
  const sameUser = { ...first, cookie: signedInAgain };
  assert.deepEqual(await (await savedRequest(offline, "GET", sameUser)).json(), { userId: first.id, opportunities: [snapshot] });
  assert.equal((await savedRequest(offline, "DELETE", sameUser)).status, 204);
  assert.deepEqual(await (await savedRequest(offline, "GET", sameUser)).json(), { userId: first.id, opportunities: [] });
});

test("a save waiting on board resolution cannot commit after logout and account switch", async (context) => {
  const { database, auth, request } = setup(context);
  const first = await savedUser(request, "waiting-first@example.test");
  const independentCookie = sessionCookie(await request("sign-in/email", {
    email: "waiting-first@example.test", password: credentials.password,
  }));
  const nextCredentials = { email: "waiting-second@example.test", password: credentials.password };
  assert.equal((await request("sign-up/email", { ...nextCredentials, name: "Second user" }, first.cookie)).status, 204);
  const started = Promise.withResolvers();
  const release = Promise.withResolvers();
  context.mock.method(globalThis, "fetch", async () => Response.json([listing]));
  const handler = createSavedOpportunitiesHandler(database, auth, origin, async (employer) => {
    started.resolve();
    await release.promise;
    return retrieveLeverOpportunities(employer);
  });

  const saving = savedRequest(handler, "POST", first);
  await started.promise;
  const replacement = await request("sign-in/email", nextCredentials, first.cookie);
  assert.equal(replacement.status, 409);
  assert.equal(replacement.headers.get("cache-control"), "private, no-store");
  assert.deepEqual(replacement.headers.getSetCookie(), []);
  assert.equal((await (await request("get-session", undefined, first.cookie)).json()).id, first.id);

  // The supported switch signs out in this browser before the next sign-in.
  assert.equal((await request("sign-out", {}, first.cookie)).status, 204);
  const secondCookie = sessionCookie(await request("sign-in/email", nextCredentials));
  const secondUser = await (await request("get-session", undefined, secondCookie)).json();
  const second = { id: secondUser.id, cookie: secondCookie };
  assert.equal((await savedRequest(handler, "POST", second, {
    ...savedIdentity, expectedUserId: first.id,
  })).status, 409);
  release.resolve();
  assert.equal((await saving).status, 409);
  assert.equal(database.prepare("SELECT count(*) AS count FROM saved_opportunity").get().count, 0);

  // Signing out one browser leaves a separate session for the same account usable.
  const independent = { ...first, cookie: independentCookie };
  assert.equal((await savedRequest(handler, "POST", independent)).status, 200);
  assert.equal(database.prepare("SELECT user_id FROM saved_opportunity").get().user_id, first.id);
});

test("a write paused in body parsing cannot return or remove a private save after logout", async (context) => {
  const { database, auth, request } = setup(context);
  context.mock.method(globalThis, "fetch", async () => Response.json([listing]));
  const handler = createSavedOpportunitiesHandler(database, auth, origin, retrieveLeverOpportunities);
  for (const method of ["POST", "DELETE"]) {
    const user = await savedUser(request, `body-${method.toLowerCase()}@example.test`);
    assert.equal((await savedRequest(handler, "POST", user)).status, 200);
    const reading = Promise.withResolvers();
    let stream;
    const body = new ReadableStream({
      start(controller) { stream = controller; },
      pull() { reading.resolve(); },
    }, { highWaterMark: 0 });
    const writing = handler(new Request(origin + "/api/saved-opportunities", {
      method,
      headers: { Origin: origin, Cookie: user.cookie, "Content-Type": "application/json" },
      body,
      duplex: "half",
    }));
    await reading.promise;
    assert.equal((await request("sign-out", {}, user.cookie)).status, 204);
    stream.enqueue(new TextEncoder().encode(JSON.stringify({ ...savedIdentity, expectedUserId: user.id })));
    stream.close();
    const rejected = await writing;
    assert.equal(rejected.status, 409);
    assert.equal(rejected.headers.get("cache-control"), "private, no-store");
    assert.deepEqual(await rejected.json(), { error: "account_changed" });
    assert.ok(database.prepare("SELECT 1 FROM saved_opportunity WHERE user_id = ?").get(user.id));
  }
});

test("migration 002 upgrades a populated Phase 5A database without changing sessions or accounts", async (context) => {
  const { database, auth, request, migrate } = setup(context, { phase5aOnly: true });
  const user = await savedUser(request, credentials.email);
  const snapshot = (table) => database.prepare(`SELECT * FROM "${table}"`).all();
  const before = ["user", "session", "account"].map(snapshot);
  assert.equal(database.prepare("SELECT count(*) AS count FROM sqlite_master WHERE name = 'saved_opportunity'").get().count, 0);

  assert.match(migrate(), /Applied 002-saved-opportunities.sql/);
  assert.equal(migrate(), "");
  assert.deepEqual(["user", "session", "account"].map(snapshot), before);
  assert.deepEqual(database.pragma("foreign_key_check"), []);

  context.mock.method(globalThis, "fetch", async () => Response.json([listing]));
  const handler = createSavedOpportunitiesHandler(database, auth, origin, retrieveLeverOpportunities);
  assert.equal((await savedRequest(handler, "POST", user)).status, 200);
  assert.equal(database.prepare("SELECT user_id FROM saved_opportunity").get().user_id, user.id);
});

test("authenticated Ashby saves use registered source data and remain private", async (context) => {
  const { database, auth, request } = setup(context);
  const first = await savedUser(request, "ashby-first@example.test");
  const second = await savedUser(request, "ashby-second@example.test");
  const sourceId = "a1b2c3d4-1234-4abc-9def-123456789abc";
  const identity = { sourceProvider: "ashby", boardId: "halter", sourceId };
  const sourceUrl = `https://jobs.ashbyhq.com/halter/${sourceId}`;
  const applyUrl = sourceUrl + "/application";
  const mock = context.mock.method(globalThis, "fetch", async (url) => {
    assert.equal(url, "https://api.ashbyhq.com/posting-api/job-board/halter");
    return Response.json({ jobs: [{ isListed: true, title: "Data Analyst",
      jobUrl: sourceUrl, applyUrl, location: "Remote", employmentType: "FullTime",
      descriptionPlain: "Analyze agricultural data." }] });
  });
  const handler = createSavedOpportunitiesHandler(database, auth, origin);
  assert.equal((await savedRequest(handler, "POST", first, {
    ...identity, sourceId: "../invalid",
  })).status, 400);
  assert.equal((await savedRequest(handler, "POST", first, {
    ...identity, boardId: "unregistered",
  })).status, 400);
  const response = await savedRequest(handler, "POST", first, {
    ...identity, title: "Spoofed title", employer: "Spoofed employer",
    applicationUrl: "https://attacker.example", sourceUrl: "https://attacker.example",
  });
  assert.equal(response.status, 200);
  const saved = await response.json();
  assert.deepEqual(saved, { ...identity, title: "Data Analyst", employer: "Halter",
    location: "Remote", sourceUrl, applicationUrl: applyUrl, savedAt: saved.savedAt });
  assert.deepEqual(await (await savedRequest(handler, "GET", first)).json(), {
    userId: first.id, opportunities: [saved],
  });
  assert.deepEqual(await (await savedRequest(handler, "GET", second)).json(), {
    userId: second.id, opportunities: [],
  });
  assert.equal((await savedRequest(handler, "POST", first, identity)).status, 200);
  assert.equal(mock.mock.callCount(), 1);
  assert.equal(database.prepare("SELECT count(*) AS count FROM saved_opportunity WHERE source_provider = 'ashby'").get().count, 1);
  assert.equal((await savedRequest(handler, "DELETE", first, identity)).status, 204);
  assert.deepEqual(await (await savedRequest(handler, "GET", first)).json(), {
    userId: first.id, opportunities: [],
  });
});

test("authenticated Greenhouse saves resolve trusted board data and survive refresh", async (context) => {
  const { database, auth, request } = setup(context);
  const first = await savedUser(request, "greenhouse-first@example.test");
  const second = await savedUser(request, "greenhouse-second@example.test");
  const identity = { sourceProvider: "greenhouse", boardId: "coreweave", sourceId: "12345" };
  const url = "https://job-boards.greenhouse.io/coreweave/jobs/12345";
  const mock = context.mock.method(globalThis, "fetch", async (address) => {
    assert.equal(address, "https://boards-api.greenhouse.io/v1/boards/coreweave/jobs?content=true");
    return Response.json({ jobs: [{
      id: 12345, title: "Platform Engineer", location: { name: "New York, NY" },
      absolute_url: url, content: "&lt;p&gt;Build cloud systems.&lt;/p&gt;",
    }] });
  });
  const handler = createSavedOpportunitiesHandler(database, auth, origin);
  assert.equal((await savedRequest(handler, "POST", first, { ...identity, sourceId: "not-a-number" })).status, 400);
  const savedResponse = await savedRequest(handler, "POST", first, {
    ...identity, title: "Spoofed title", employer: "Spoofed employer", sourceUrl: "https://example.com/fake",
  });
  assert.equal(savedResponse.status, 200);
  const saved = await savedResponse.json();
  assert.deepEqual(saved, {
    ...identity,
    title: "Platform Engineer",
    employer: "CoreWeave",
    location: "New York, NY",
    sourceUrl: url,
    applicationUrl: url,
    savedAt: saved.savedAt,
  });
  assert.ok(Number.isFinite(Date.parse(saved.savedAt)));
  assert.deepEqual(await (await savedRequest(handler, "GET", first)).json(), {
    userId: first.id, opportunities: [saved],
  });
  assert.deepEqual(await (await savedRequest(handler, "GET", second)).json(), {
    userId: second.id, opportunities: [],
  });
  assert.equal((await savedRequest(handler, "POST", first, identity)).status, 200);
  assert.equal(mock.mock.callCount(), 1);
  assert.equal(database.prepare("SELECT count(*) AS total FROM saved_opportunity WHERE source_provider = 'greenhouse'").get().total, 1);
  assert.equal((await savedRequest(handler, "DELETE", first, identity)).status, 204);
  assert.deepEqual(await (await savedRequest(handler, "GET", first)).json(), {
    userId: first.id, opportunities: [],
  });
});

test("registered dotted Lever board IDs remain saveable without accepting malformed IDs", async (context) => {
  const { database, auth, request } = setup(context);
  const user = await savedUser(request, "dotted-board@example.test");
  const identity = { sourceProvider: "lever", boardId: "thea.energy", sourceId: "job-123" };
  const url = "https://jobs.lever.co/thea.energy/job-123";
  let lookups = 0;
  const handler = createSavedOpportunitiesHandler(database, auth, origin, async (employer) => {
    lookups++;
    assert.equal(employer.name, "Thea Energy");
    assert.equal(employer.boardId, identity.boardId);
    return { ok: true, opportunities: [{
      sourceId: identity.sourceId, title: "Systems Engineer", companyName: employer.name,
      location: "Boston", additionalLocations: null, country: "USA",
      sourceUrl: url, applicationUrl: url + "/apply",
    }] };
  });
  assert.equal((await savedRequest(handler, "POST", user, {
    ...identity, boardId: "thea..energy",
  })).status, 400);
  const response = await savedRequest(handler, "POST", user, identity);
  assert.equal(response.status, 200);
  const saved = await response.json();
  assert.equal(saved.boardId, "thea.energy");
  assert.equal(saved.employer, "Thea Energy");
  assert.equal(saved.sourceUrl, url);
  assert.equal(lookups, 1);
  assert.equal(database.prepare(
    "SELECT count(*) AS total FROM saved_opportunity WHERE board_id = 'thea.energy'"
  ).get().total, 1);
  assert.equal((await savedRequest(handler, "DELETE", user, identity)).status, 204);
});
