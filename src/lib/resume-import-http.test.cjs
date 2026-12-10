/* eslint-disable @typescript-eslint/no-require-imports */
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { readFileSync } = require("node:fs");
const ts = require("typescript");

require.extensions[".ts"] = (module, filename) => {
  const { outputText } = ts.transpileModule(readFileSync(filename, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  module._compile(outputText, filename);
};
const { handleResumeImport } = require("./resume-import-handler.ts");
const origin = "https://atlas.example.test";
function post(text, headers = {}) {
  return new Request(origin + "/api/resume-import", {
    method: "POST", headers: { Origin: origin, "Content-Type": "application/json", ...headers },
    body: JSON.stringify({ text }),
  });
}
const source = "Jane Doe\njane@example.org\nSkills: Python and JavaScript. Created a Next.js website and tested API routes.";

test("import HTTP endpoint rejects cross-origin and invalid submissions without calling AI", async () => {
  let called = false;
  const old = global.fetch;
  global.fetch = async () => { called = true; throw new Error("unexpected provider call"); };
  try {
    assert.equal((await handleResumeImport(post(source, { Origin: "https://malicious.example.test" }))).status, 403);
    assert.equal((await handleResumeImport(post("short"))).status, 422);
    assert.equal((await handleResumeImport(post("x".repeat(14_100)))).status, 413);
    assert.equal((await handleResumeImport(post(source, { "Content-Type": "text/plain" }))).status, 400);
    assert.equal(called, false);
  } finally { global.fetch = old; }
});

test("import HTTP endpoint redacts sensitive information before Groq and validates evidence", async () => {
  const oldFetch = global.fetch;
  const oldKey = process.env.GROQ_API_KEY;
  const oldModel = process.env.GROQ_MODEL;
  process.env.GROQ_API_KEY = "test-only";
  process.env.GROQ_MODEL = "test-model";
  const modelOutput = {
    skills: [{ value: "Python", quote: "Skills: Python and JavaScript" }],
    education: [], experience: [],
    careerInterests: [{ value: "Web application development", quote: "Created a Next.js website" }],
  };
  let providerCalls = 0;
  global.fetch = async (_url, options) => {
    providerCalls++;
    const payload = JSON.parse(options.body);
    const sent = payload.messages[1].content;
    assert.doesNotMatch(sent, /Jane Doe|jane@example.org/);
    assert.match(sent, /\[NAME\]|\[EMAIL\]/);
    return Response.json({ choices: [{ message: { content: JSON.stringify(modelOutput) } }] });
  };
  try {
    const response = await handleResumeImport(post(source));
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("Cache-Control"), "private, no-store");
    const data = await response.json();
    assert.equal(data.extraction.skills[0].value, "Python");
    assert.equal(data.extraction.careerInterests[0].value, "Web application development");
    assert.equal(providerCalls, 1);
    modelOutput.skills[0].value = "AWS";
    const denied = await handleResumeImport(post(source));
    assert.equal(denied.status, 502);
    assert.deepEqual(await denied.json(), { error: "invalid_analysis_response" });
  } finally {
    global.fetch = oldFetch;
    if (oldKey === undefined) delete process.env.GROQ_API_KEY; else process.env.GROQ_API_KEY = oldKey;
    if (oldModel === undefined) delete process.env.GROQ_MODEL; else process.env.GROQ_MODEL = oldModel;
  }
});

test("PDF upload yields a dedicated extraction error rather than blaming Groq", async () => {
  let called = false;
  const old = global.fetch;
  global.fetch = async () => { called = true; throw new Error("unexpected provider call"); };
  try {
    const form = new FormData();
    form.set("file", new File([Buffer.from("%PDF-1.4\n" + "broken ".repeat(20))], "broken.pdf", { type: "application/pdf" }));
    const response = await handleResumeImport(new Request(origin + "/api/resume-import", {
      method: "POST", headers: { Origin: origin }, body: form,
    }));
    assert.equal(response.status, 400);
    assert.deepEqual(await response.json(), { error: "pdf_extraction_failed" });
    assert.equal(called, false);
  } finally { global.fetch = old; }
});
