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

function setup(context) {
  const dir = mkdtempSync(join(tmpdir(), "atlas-auth-"));
  const path = join(dir, "test.sqlite");
  const migrate = () => execFileSync(process.execPath, ["scripts/migrate-db.mjs"], {
    env: { ...process.env, DATABASE_PATH: path },
    encoding: "utf8",
  });
  const initialMigration = migrate();
  const database = new Database(path);
  database.pragma("foreign_keys = ON");
  context.after(() => {
    database.close();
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
  return { database, request, migrate, initialMigration };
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
  assert.equal((await request("sign-in/email", { ...credentials, password: "an incorrect passphrase" })).status, 401);
});

test("session reads are private, name updates require the owning session, and logout revokes its token", async (context) => {
  const { database, request } = setup(context);
  await request("sign-up/email", { ...credentials, name: "Student" });
  const second = { email: "other@example.test", password: credentials.password };
  await request("sign-up/email", { ...second, name: "Other" });
  assert.equal((await request("update-user", { name: "Anonymous" })).status, 401);
  assert.equal(await (await request("get-session")).json(), null);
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
  assert.equal((await request("update-user", { name: "Expired" }, secondCookie)).status, 401);
  assert.equal((await request("change-password", {}, secondCookie)).status, 404);
});

test("credential requests have a shared rate limit and bounded concurrency despite spoofed forwarding headers", async (context) => {
  const { request } = setup(context);
  const attempts = await Promise.all(Array.from({ length: 6 }, (_, index) =>
    request("sign-in/email", credentials, null, origin, { "x-forwarded-for": `192.0.2.${index}` }),
  ));
  assert.equal(attempts.filter((response) => response.status === 401).length, 2);
  assert.equal(attempts.filter((response) => response.headers.get("Retry-After") === "3").length, 4);
  for (let index = 0; index < 18; index++) {
    const response = await request("sign-in/email", credentials, null, origin, { "x-forwarded-for": `192.0.2.${index + 10}` });
    assert.equal(response.status, 401);
  }
  const limited = await request("sign-in/email", credentials);
  assert.equal(limited.status, 429);
  assert.ok(Number(limited.headers.get("Retry-After")) > 0);
});
