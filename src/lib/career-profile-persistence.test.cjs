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
const { createCareerProfileHandler, validProfileDraft } = require("./career-profile-persistence.ts");
const origin = "https://atlas.example.test";

function setup(t) {
  const dir = mkdtempSync(join(tmpdir(), "atlas-profile-"));
  const path = join(dir, "test.sqlite");
  execFileSync(process.execPath, ["scripts/migrate-db.mjs"], { env: { ...process.env, DATABASE_PATH: path } });
  const db = new Database(path);
  db.pragma("foreign_keys = ON");
  t.after(() => { if (db.open) db.close(); rmSync(dir, { recursive: true, force: true }); });
  const auth = createAuth(db, origin, "isolated-testing-secret-at-least-32-chars");
  const account = createAccountHandler(auth, origin);
  const profile = createCareerProfileHandler(db, auth, origin);
  const password = "a long sample passphrase";
  async function user(email) {
    await account(new Request(origin + "/api/auth/sign-up/email", { method: "POST",
      headers: { Origin: origin, "Content-Type": "application/json" },
      body: JSON.stringify({ name: "Student", email, password }) }));
    const login = await account(new Request(origin + "/api/auth/sign-in/email", { method: "POST",
      headers: { Origin: origin, "Content-Type": "application/json" },
      body: JSON.stringify({ email, password }) }));
    assert.equal(login.status, 204);
    const cookie = login.headers.getSetCookie().find((entry) => entry.includes("session_token=")).split(";")[0];
    const response = await account(new Request(origin + "/api/auth/get-session", { headers: { Cookie: cookie } }));
    return { cookie, id: (await response.json()).id };
  }
  function request(method, owner, body, options = {}) {
    const headers = { Origin: origin, ...(owner && { Cookie: owner.cookie }), ...options.headers };
    if (method !== "GET") headers["Content-Type"] = options.contentType ?? "application/json";
    return profile(new Request(origin + "/api/career-profile", {
      method, headers, signal: options.signal,
      body: method === "GET" ? undefined : options.raw ?? JSON.stringify({ expectedUserId: owner?.id, ...body }),
    }));
  }
  return { db, user, request, profile };
}
const draft = { careerInterests: "IT internships", skills: "React, Python", experience: "Projects", education: "IT" };

test("profile API rejects signed-out requests, wrong origins, and malformed drafts", async (t) => {
  const { user, request } = setup(t);
  for (const method of ["GET", "PUT", "DELETE"]) {
    const result = await request(method, null);
    assert.equal(result.status, 403);
    assert.equal(result.headers.get("Cache-Control"), "private, no-store");
  }
  const owner = await user("profile-validate@example.test");
  assert.equal((await request("PUT", owner, { version: null, draft }, {
    headers: { Origin: "https://evil.example.test" },
  })).status, 403);
  assert.equal((await request("PUT", owner, { version: null, expectedUserId: "different", draft })).status, 409);
  assert.equal((await request("POST", owner, { version: null, draft })).status, 405);
  for (const bad of [
    { ...draft, skills: Array(31).fill("skill").join(",") },
    { ...draft, skills: "x".repeat(121) },
    { ...draft, careerInterests: "x".repeat(1001) },
    { ...draft, education: 3 },
    null,
  ]) assert.equal((await request("PUT", owner, { version: null, draft: bad })).status, 400);
  assert.equal(validProfileDraft(draft), true);
  assert.equal((await request("PUT", owner, { version: "invalid", draft })).status, 409);
});

test("profiles are account-owned and survive new sessions and database reconnection", async (t) => {
  const { db, user, request } = setup(t);
  const first = await user("profile-first@example.test");
  const second = await user("profile-second@example.test");
  const initial = await (await request("GET", first)).json();
  assert.deepEqual(initial, { userId: first.id, draft: null, version: null });
  const savedResponse = await request("PUT", first, { version: null, draft });
  assert.equal(savedResponse.status, 200);
  const saved = await savedResponse.json();
  assert.deepEqual(saved.draft, draft);
  assert.ok(saved.version);
  assert.deepEqual(await (await request("GET", first)).json(), saved);
  assert.deepEqual(await (await request("GET", second)).json(), { userId: second.id, draft: null, version: null });
  const afterReopen = new Database(db.name, { readonly: true });
  assert.equal(afterReopen.prepare("SELECT draft_json FROM career_profile WHERE user_id = ?").get(first.id).draft_json, JSON.stringify(draft));
  afterReopen.close();
  assert.equal((await request("DELETE", second, { version: null })).status, 200);
  assert.equal((await request("PUT", second, { version: null, draft })).status, 409);
  assert.deepEqual(await (await request("GET", first)).json(), saved);
});

test("stale versions cannot overwrite a newer save or resurrect deleted profiles", async (t) => {
  const { user, request } = setup(t);
  const first = await user("profile-conflict@example.test");
  const original = await (await request("PUT", first, { version: null, draft })).json();
  const updated = await (await request("PUT", first, { version: original.version, draft: { ...draft, experience: "Updated" } })).json();
  assert.notEqual(updated.version, original.version);
  assert.equal((await request("PUT", first, { version: original.version, draft })).status, 409);
  assert.equal((await request("DELETE", first, { version: original.version })).status, 409);
  assert.equal((await request("DELETE", first, { version: updated.version })).status, 200);
  const erased = await (await request("GET", first)).json();
  assert.equal(erased.userId, first.id);
  assert.equal(erased.draft, null);
  assert.ok(erased.version && erased.version !== updated.version);
  assert.equal((await request("PUT", first, { version: updated.version, draft })).status, 409);
  assert.equal((await request("PUT", first, { version: null, draft })).status, 409);
  assert.equal((await request("PUT", first, { version: erased.version, draft })).status, 200);
});

test("session revocation and account switching block writes", async (t) => {
  const { db, user, request } = setup(t);
  const first = await user("profile-revoked@example.test");
  const second = await user("profile-other@example.test");
  assert.equal((await request("PUT", first, { expectedUserId: second.id, version: null, draft })).status, 409);
  db.prepare("DELETE FROM session WHERE userId = ?").run(first.id);
  assert.notEqual((await request("PUT", first, { version: null, draft })).status, 200);
  assert.deepEqual(await (await request("GET", second)).json(), { userId: second.id, draft: null, version: null });
});
