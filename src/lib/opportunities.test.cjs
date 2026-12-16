/* eslint-disable @typescript-eslint/no-require-imports */
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { test } = require("node:test");
const ts = require("typescript");

require.extensions[".ts"] = (module, filename) => {
  const source = readFileSync(filename, "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
  });
  module._compile(outputText, filename);
};

const { verifyOpportunityAvailability } = require("./availability");
const { detectApplicationDeadline, deadlineDate, compareDeadlines } = require("./deadline");
const { retrieveLeverOpportunities } = require("./lever");
const { retrieveAshbyOpportunities } = require("./ashby");
const { filterOpportunities } = require("./opportunities");
const {
  analyzeOpportunity,
  parseAnalysisRequest,
  validateOpportunityAnalysis,
} = require("./opportunity-analysis");

const employer = {
  name: "Duetti",
  provider: "lever",
  boardId: "duetti",
};

function createOpportunity(overrides = {}) {
  return {
    sourceProvider: "lever",
    sourceId: "posting-1",
    companyName: "Duetti",
    title: "Software Engineer",
    location: "New York",
    additionalLocations: null,
    country: null,
    employmentType: "Full-time",
    workplaceType: "On-site",
    listingCreatedAt: null,
    description: null,
    deadlineEvidence: { status: "not-detected", supportingText: null },
    sourceUrl: "https://jobs.lever.co/duetti/posting-1",
    applicationUrl: "https://jobs.lever.co/duetti/posting-1/apply",
    ...overrides,
  };
}

function validAnalysis() {
  return {
    careerAlignmentExplanation: "SQL experience aligns with the role.",
    qualificationAssessments: [
      { requirement: "SQL", classification: "required", status: "supported", profileExcerpt: "SQL", jobExcerpt: "SQL required", explanation: "SQL is directly evidenced." },
      { requirement: "AWS experience", classification: "preferred", status: "unknown", profileExcerpt: null, jobExcerpt: "Experience with AWS preferred", explanation: "AWS experience is not established by the profile." },
    ],
    otherDemonstratedStrengths: [],
    importantUncertainties: ["The profile does not mention AWS experience."],
  };
}

function validProfile() {
  return {
    careerInterests: "Data analytics",
    skills: ["SQL"],
  };
}

function configureGroq(t) {
  const previousKey = process.env.GROQ_API_KEY;
  const previousModel = process.env.GROQ_MODEL;
  process.env.GROQ_API_KEY = "test-key";
  process.env.GROQ_MODEL = "test-model";
  t.after(() => {
    if (previousKey === undefined) {
      delete process.env.GROQ_API_KEY;
    } else {
      process.env.GROQ_API_KEY = previousKey;
    }
    if (previousModel === undefined) {
      delete process.env.GROQ_MODEL;
    } else {
      process.env.GROQ_MODEL = previousModel;
    }
  });
}

function captureErrors(t) {
  const entries = [];
  t.mock.method(console, "error", (...args) => {
    entries.push(args);
  });
  return entries;
}

test("internship filtering recognizes titles misclassified as full-time", () => {
  const opportunity = createOpportunity({
    title: "Summer Product Intern",
    employmentType: "Full-time",
  });
  const typedAsInternship = createOpportunity({
    title: "Product Associate",
    employmentType: "Internship",
  });

  assert.deepEqual(
    filterOpportunities([opportunity, typedAsInternship], {
      employmentType: "INTERNSHIP",
    }),
    [opportunity, typedAsInternship],
  );
});

test("location filtering checks additional locations case-insensitively", () => {
  const opportunity = createOpportunity({
    additionalLocations: ["Toronto, Canada"],
  });

  assert.deepEqual(
    filterOpportunities([opportunity], { location: "TORONTO" }),
    [opportunity],
  );
});

test("filters handle missing fields and preserve results with no filters", () => {
  const opportunity = createOpportunity({
    location: null,
    additionalLocations: null,
    workplaceType: null,
    description: null,
  });

  assert.equal(filterOpportunities([opportunity], {}).length, 1);
  assert.equal(
    filterOpportunities([opportunity], { location: "Toronto" }).length,
    0,
  );
  assert.deepEqual(detectApplicationDeadline(null), {
    status: "not-detected",
    supportingText: null,
  });
});

test("deadline detection requires explicit wording and retains supporting text", () => {
  const detected = detectApplicationDeadline(
    "The internship starts June 1, 2027. Apply by January 12, 2027.",
  );
  assert.deepEqual(detected, {
    status: "explicit",
    supportingText: "Apply by January 12, 2027.",
  });

  assert.deepEqual(
    detectApplicationDeadline(
      "Posted January 12, 2027. The internship starts June 1, 2027.",
    ),
    { status: "not-detected", supportingText: null },
  );
});

test("Lever postings with missing optional data normalize to null", async (t) => {
  t.mock.method(globalThis, "fetch", async () =>
    Response.json([{ id: "posting-1", text: "Analyst" }]),
  );

  const result = await retrieveLeverOpportunities(employer);
  assert.equal(result.ok, true);
  if (!result.ok) {
    return;
  }

  assert.equal(result.opportunities[0].location, null);
  assert.equal(result.opportunities[0].employmentType, null);
  assert.equal(result.opportunities[0].description, null);
  assert.deepEqual(result.opportunities[0].deadlineEvidence, {
    status: "not-detected",
    supportingText: null,
  });
});

test("availability verification distinguishes unavailable and inconclusive responses", async (t) => {
  const fetchMock = t.mock.method(
    globalThis,
    "fetch",
    async () => new Response(null, { status: 404 }),
  );
  const opportunity = createOpportunity();

  const unavailable = await verifyOpportunityAvailability(opportunity);
  assert.equal(unavailable.status, "unavailable");
  assert.equal(unavailable.httpStatus, 404);
  assert.ok(unavailable.checkedAt);

  fetchMock.mock.mockImplementation(async () => new Response(null, { status: 503 }));
  const inconclusive = await verifyOpportunityAvailability(opportunity);
  assert.equal(inconclusive.status, "inconclusive");
  assert.equal(inconclusive.httpStatus, 503);
});

test("availability verification reports reachable pages without claiming applications are open", async (t) => {
  t.mock.method(globalThis, "fetch", async () => new Response(null, { status: 200 }));
  const result = await verifyOpportunityAvailability(createOpportunity());

  assert.equal(result.status, "reachable");
  assert.equal(result.httpStatus, 200);
  assert.ok(result.checkedAt);
});

test("availability verification rejects untrusted application URLs without fetching", async (t) => {
  const fetchMock = t.mock.method(globalThis, "fetch");
  const result = await verifyOpportunityAvailability(
    createOpportunity({ applicationUrl: "https://example.com/apply" }),
  );

  assert.equal(result.status, "inconclusive");
  assert.equal(fetchMock.mock.callCount(), 0);
});

test("analysis request validation rejects invalid providers and overlong profile fields", () => {
  assert.equal(
    parseAnalysisRequest({
      sourceProvider: "unknown",
      employer: "Duetti",
      sourceId: "posting-1",
      profile: validProfile(),
    }),
    null,
  );
  assert.equal(
    parseAnalysisRequest({
      sourceProvider: "lever",
      employer: "Duetti",
      sourceId: "posting-1",
      profile: { ...validProfile(), careerInterests: "x".repeat(1_001) },
    }),
    null,
  );
});

test("analysis rejects missing Groq credentials without making a request", async (t) => {
  const previousKey = process.env.GROQ_API_KEY;
  const previousModel = process.env.GROQ_MODEL;
  delete process.env.GROQ_API_KEY;
  delete process.env.GROQ_MODEL;
  t.after(() => {
    if (previousKey !== undefined) process.env.GROQ_API_KEY = previousKey;
    if (previousModel !== undefined) process.env.GROQ_MODEL = previousModel;
  });
  const fetchMock = t.mock.method(globalThis, "fetch");

  const result = await analyzeOpportunity(
    createOpportunity({ description: "SQL required" }),
    validProfile(),
  );

  assert.deepEqual(result, {
    ok: false,
    reason: "missing-configuration",
  });
  assert.equal(fetchMock.mock.callCount(), 0);
});

test("analysis rejects malformed Groq JSON", async (t) => {
  configureGroq(t);
  const logs = captureErrors(t);
  t.mock.method(globalThis, "fetch", async () =>
    Response.json({
      choices: [
        {
          message: { content: "not valid json" },
          finish_reason: "length",
        },
      ],
    }),
  );

  const result = await analyzeOpportunity(
    createOpportunity({
      description: "SQL required",
    }),
    validProfile(),
  );
  assert.deepEqual(result, { ok: false, reason: "invalid-model-output" });
  const expected = [
    "[opportunity-analysis] Invalid Groq model output",
    { category: "invalid-analysis-json", finishReason: "length" },
  ];
  assert.deepEqual(logs, [expected, expected]);
});

test("analysis rejects unsupported application status and compatibility scores", () => {
  const withStatus = validAnalysis();
  withStatus.careerAlignmentExplanation = "Applications are open.";
  assert.equal(
    validateOpportunityAnalysis(
      withStatus,
      "SQL required. Experience with AWS preferred",
      validProfile(),
    ),
    null,
  );

  const withScore = validAnalysis();
  withScore.careerAlignmentExplanation = "This is an 85% match.";
  assert.equal(
    validateOpportunityAnalysis(
      withScore,
      "SQL required. Experience with AWS preferred",
      validProfile(),
    ),
    null,
  );
});

test("analysis rejects evidence that is not in the original job description", async (t) => {
  configureGroq(t);
  const logs = captureErrors(t);
  const unsupported = validAnalysis();
  unsupported.qualificationAssessments[0].jobExcerpt = "Kubernetes expert";
  t.mock.method(globalThis, "fetch", async () =>
    Response.json({
      choices: [
        {
          message: { content: JSON.stringify(unsupported) },
          finish_reason: "stop",
        },
      ],
    }),
  );

  const result = await analyzeOpportunity(
    createOpportunity({
      description: "SQL required. Experience with AWS preferred",
    }),
    validProfile(),
  );
  assert.deepEqual(result, { ok: false, reason: "invalid-model-output" });
  const expected = [
    "[opportunity-analysis] Invalid Groq model output",
    {
      category: "job-excerpt-not-found",
      field: "qualificationAssessments.jobExcerpt",
      finishReason: "stop",
    },
  ];
  assert.deepEqual(logs, [expected, expected]);
});

test("analysis logs fixed categories and fields for schema and evidence failures", async (t) => {
  configureGroq(t);
  const logs = captureErrors(t);
  const opportunity = createOpportunity({
    description: "SQL required. Experience with AWS preferred",
  });
  const profile = validProfile();
  const cases = [
    {
      category: "invalid-top-level-schema",
      change: (analysis) => {
        analysis["private model key"] = "private model text";
      },
    },
    {
      category: "invalid-field",
      field: "careerAlignmentExplanation",
      change: (analysis) => {
        delete analysis.careerAlignmentExplanation;
      },
    },
    {
      category: "invalid-assessment-structure",
      field: "qualificationAssessments",
      change: (analysis) => {
        analysis.qualificationAssessments[0] = null;
      },
    },
    {
      category: "profile-excerpt-not-found",
      field: "qualificationAssessments.profileExcerpt",
      change: (analysis) => {
        analysis.qualificationAssessments[0].profileExcerpt = "Data analytics\\nSQL";
      },
    },
    {
      category: "invalid-assessment-status",
      field: "qualificationAssessments.status",
      change: (analysis) => {
        analysis.qualificationAssessments[1].status = "supported";
      },
    },
    {
      category: "duplicate-assessment",
      field: "qualificationAssessments",
      change: (analysis) => {
        analysis.qualificationAssessments.push({...analysis.qualificationAssessments[0], status: "partial"});
      },
    },
    {
      category: "forbidden-claim",
      field: "careerAlignmentExplanation",
      change: (analysis) => {
        analysis.careerAlignmentExplanation = "Applications are open.";
      },
    },
    {
      name: "unexpected model-generated supporting excerpts",
      category: "invalid-top-level-schema",
      change: (analysis) => {
        analysis.supportingExcerpts = ["SQL required"];
      },
    },
    {
      category: "invalid-uncertainty-field",
      field: "importantUncertainties",
      change: (analysis) => {
        analysis.importantUncertainties = ["x".repeat(601)];
      },
    },
  ];

  for (const { name, category, field, change } of cases) {
    await t.test(name ?? category, async (subtest) => {
      const analysis = validAnalysis();
      change(analysis);
      subtest.mock.method(globalThis, "fetch", async () =>
        Response.json({
          choices: [
            {
              message: { content: JSON.stringify(analysis) },
              finish_reason: "stop",
            },
          ],
        }),
      );

      assert.deepEqual(await analyzeOpportunity(opportunity, profile), {
        ok: false,
        reason: "invalid-model-output",
      });
      const expected = [
        "[opportunity-analysis] Invalid Groq model output",
        {
          category,
          ...(field === undefined ? {} : { field }),
          finishReason: "stop",
        },
      ];
      assert.deepEqual(logs.splice(0), [expected, expected]);
    });
  }
});

test("analysis reports Groq API failures without exposing provider details", async (t) => {
  configureGroq(t);
  const logs = captureErrors(t);
  t.mock.method(
    globalThis,
    "fetch",
    async () =>
      Response.json(
        {
          error: {
            code: "invalid_api_key",
            type: "authentication_error",
            message:
              "Provider rejected test-key for private interest and Secret job text. Bearer abcsecret987",
          },
        },
        { status: 500 },
      ),
  );

  const result = await analyzeOpportunity(
    createOpportunity({ description: "Secret job text" }),
    { ...validProfile(), careerInterests: "private interest" },
  );
  assert.deepEqual(result, { ok: false, reason: "api-error" });
  assert.deepEqual(logs, [
    [
      "[opportunity-analysis] Groq HTTP error",
      { status: 500, code: "invalid_api_key", type: "authentication_error" },
    ],
  ]);
});

test("analysis logs allowlisted network exception categories", async (t) => {
  configureGroq(t);
  const logs = captureErrors(t);
  t.mock.method(globalThis, "fetch", async () => {
    throw new TypeError("fetch failed for private interest");
  });

  const result = await analyzeOpportunity(
    createOpportunity({ description: "Secret job text" }),
    { ...validProfile(), careerInterests: "private interest" },
  );

  assert.deepEqual(result, { ok: false, reason: "api-error" });
  assert.deepEqual(logs, [
    ["[opportunity-analysis] Groq network exception", { category: "TypeError" }],
  ]);
});

test("analysis replaces unrecognized Groq diagnostic fields with unknown", async (t) => {
  configureGroq(t);
  const logs = captureErrors(t);
  const profile = { ...validProfile(), careerInterests: "private interest" };
  const opportunity = createOpportunity({ description: "Secret job text" });
  const exception = new Error("Private exception message");
  exception.name = profile.careerInterests;
  const responses = [
    Response.json(
      {
        error: {
          code: "invalid_api_key plus test-key",
          type: opportunity.description,
          message: profile.careerInterests,
        },
      },
      { status: 400 },
    ),
    ...Array.from({ length: 2 }, () => Response.json({
      choices: [
        {
          finish_reason: "stop plus private interest",
          message: { content: "raw model output" },
        },
      ],
    })),
  ];
  t.mock.method(globalThis, "fetch", async () => {
    const response = responses.shift();
    if (!response) throw exception;
    return response;
  });

  assert.deepEqual(await analyzeOpportunity(opportunity, profile), {
    ok: false,
    reason: "api-error",
  });
  assert.deepEqual(await analyzeOpportunity(opportunity, profile), {
    ok: false,
    reason: "invalid-model-output",
  });
  assert.deepEqual(await analyzeOpportunity(opportunity, profile), {
    ok: false,
    reason: "api-error",
  });
  assert.deepEqual(logs, [
    [
      "[opportunity-analysis] Groq HTTP error",
      { status: 400, code: "unknown", type: "unknown" },
    ],
    [
      "[opportunity-analysis] Invalid Groq model output",
      { category: "invalid-analysis-json", finishReason: "unknown" },
    ],
    [
      "[opportunity-analysis] Invalid Groq model output",
      { category: "invalid-analysis-json", finishReason: "unknown" },
    ],
    ["[opportunity-analysis] Groq network exception", { category: "unknown" }],
  ]);
});

test("analysis returns validated output with deduplicated supporting excerpts", async (t) => {
  configureGroq(t);
  const modelAnalysis = validAnalysis();
  modelAnalysis.qualificationAssessments.push({
    requirement: "Python",
    classification: "required",
    status: "unknown",
    jobExcerpt: "Python required",
    profileExcerpt: null,
    explanation: "Python experience is not established.",
  });
  let requestOptions;
  t.mock.method(globalThis, "fetch", async (_url, options) => {
    requestOptions = options;
    return Response.json({
      choices: [{ message: { content: JSON.stringify(modelAnalysis) } }],
    });
  });

  const result = await analyzeOpportunity(
    createOpportunity({
      description: "SQL required. Python required. Experience with AWS preferred",
    }),
    validProfile(),
  );

  assert.deepEqual(result, {
    ok: true,
    analysis: {
      ...modelAnalysis,
      supportingExcerpts: [
        "SQL required",
        "Experience with AWS preferred",
        "Python required",
      ],
    },
  });
  assert.equal(requestOptions.headers.Authorization, "Bearer test-key");
  assert.equal(requestOptions.cache, "no-store");
  const requestBody = JSON.parse(requestOptions.body);
  assert.equal(requestBody.model, "test-model");
  assert.equal(requestBody.max_tokens, 2_500);
  assert.deepEqual(requestBody.response_format, { type: "json_object" });
  const systemMessage = requestBody.messages[0];
  assert.equal(systemMessage.role, "system");
  assert.match(systemMessage.content, /explanations concise/i);
  assert.match(systemMessage.content, /short verbatim excerpts/i);
  assert.doesNotMatch(systemMessage.content, /supportingExcerpts/);
  assert.match(systemMessage.content, /omit uncertain matches/i);
  assert.match(systemMessage.content, /up to five meaningful qualifications and up to five other strengths/i);
});

test("validation derives an empty supporting excerpt array when evidence is absent", () => {
  const modelAnalysis = {
    ...validAnalysis(),
    qualificationAssessments: [],
    otherDemonstratedStrengths: [],
  };
  assert.deepEqual(
    validateOpportunityAnalysis(modelAnalysis, "SQL required", validProfile()),
    { ...modelAnalysis, supportingExcerpts: [] },
  );
});

test("verification resolves one registered listing before checking its application URL", async (context) => {
  const { POST } = require("../app/api/opportunities/verify/route.ts");
  const selectedUrl = "https://jobs.lever.co/duetti/selected/apply";
  const calls = [];
  context.mock.method(globalThis, "fetch", async (url, options) => {
    calls.push([url, options.method ?? "GET"]);
    if (options.method === "HEAD") return new Response(null, { status: 410 });

    return Response.json([
      { id: "other", text: "Other role", applyUrl: "https://jobs.lever.co/duetti/other/apply" },
      { id: "selected", text: "Selected role", applyUrl: selectedUrl },
    ]);
  });

  const response = await POST(new Request(
    "http://localhost/api/opportunities/verify?sourceProvider=lever&employer=Duetti&sourceId=selected&applicationUrl=https://example.com/ignored",
    { method: "POST" },
  ));

  assert.equal(response.status, 200);
  const evidence = await response.json();
  assert.equal(evidence.status, "unavailable");
  assert.equal(evidence.httpStatus, 410);
  assert.ok(Number.isFinite(Date.parse(evidence.checkedAt)));
  assert.deepEqual(calls, [
    ["https://api.lever.co/v0/postings/duetti?mode=json", "GET"],
    [selectedUrl, "HEAD"],
  ]);
});

test("verification skips application checks for unregistered or missing listings", async (context) => {
  const { POST } = require("../app/api/opportunities/verify/route.ts");
  const fetchMock = context.mock.method(globalThis, "fetch", async () => Response.json([]));
  const base = "http://localhost/api/opportunities/verify?sourceProvider=lever&sourceId=missing";
  const invalid = await POST(new Request(base + "&employer=Unregistered", { method: "POST" }));
  assert.equal(invalid.status, 400);
  assert.equal(fetchMock.mock.callCount(), 0);

  const missing = await POST(new Request(base + "&employer=Duetti", { method: "POST" }));
  assert.equal(missing.status, 404);
  assert.equal(fetchMock.mock.callCount(), 1);
});

test("discovery shares successful boards across filters and retries a failed board", async (context) => {
  const { GET } = require("../app/api/opportunities/route.ts");
  const clock = context.mock.method(Date, "now", () => 1_000);
  const duetti = "https://api.lever.co/v0/postings/duetti?mode=json";
  const syntax = "https://api.lever.co/v0/postings/syntax?mode=json";
  const { EMPLOYERS } = require("./companies");
  const boards = EMPLOYERS.map(e => e.provider === "greenhouse" ? `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(e.boardId)}/jobs?content=true` : e.provider === "ashby" ? `https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(e.boardId)}` : `https://api.lever.co/v0/postings/${encodeURIComponent(e.boardId)}?mode=json`);
  const calls = [];
  const firstDuetti = Promise.withResolvers();
  let duettiAttempts = 0;
  context.mock.method(globalThis, "fetch", async (url) => {
    calls.push(url);
    if (url === duetti && ++duettiAttempts === 1) return firstDuetti.promise;
    if (url !== duetti && url !== syntax) return Response.json(url.includes("boards-api.greenhouse.io") || url.includes("api.ashbyhq.com") ? { jobs: [] } : []);
    const posting = url === syntax
      ? { id: "support", text: "IT Support", workplaceType: "on-site" }
      : { id: "intern", text: "Security Intern", workplaceType: "hybrid" };
    return Response.json([posting]);
  });

  const search = async (query = "") => {
    const response = await GET(new Request("http://localhost/api/opportunities" + query));
    assert.equal(response.status, 200);
    return response.json();
  };

  const initial = search();
  const overlapping = search("?careerKeyword=security");
  // Both boards start while Duetti is still pending. Overlapping searches share those requests.
  const initialCalls = [...calls];
  firstDuetti.reject(new DOMException("Timed out", "TimeoutError"));
  const [partial, filteredPartial] = await Promise.all([initial, overlapping]);
  assert.deepEqual(initialCalls, boards.slice(0, 5));
  assert.deepEqual(partial.employers.map(({ status }) => status), boards.map(url => url === duetti ? "failed" : "success"));
  assert.match(partial.employers[0].error, /timed out/);
  assert.deepEqual(partial.opportunities.map(({ sourceId }) => sourceId), ["support"]);
  assert.equal(filteredPartial.totalCount, 0);

  clock.mock.mockImplementation(() => 2_000);
  const retry = await search("?careerKeyword=security");
  assert.deepEqual(calls, [...boards, duetti]);
  assert.deepEqual(retry.employers.map(({ status }) => status), boards.map(() => "success"));
  assert.deepEqual(retry.opportunities.map(({ sourceId }) => sourceId), ["intern"]);

  clock.mock.mockImplementation(() => 300_999);
  const cached = await search("?workplaceType=on-site");
  assert.equal(calls.length, boards.length + 1);
  assert.deepEqual(cached.opportunities.map(({ sourceId }) => sourceId), ["support"]);

  clock.mock.mockImplementation(() => 301_000);
  await search();
  assert.deepEqual(calls, [...boards, duetti, ...boards.filter(url => url !== duetti)]);

  // Direct retrieval still bypasses the discovery cache.
  await retrieveLeverOpportunities(employer);
  assert.deepEqual(calls, [...boards, duetti, ...boards.filter(url => url !== duetti), duetti]);
});

test("rolling deadlines are detected in Lever supplemental text", async (t) => {
  const policy = "CertiK accepts applications for this position on an ongoing basis.";
  t.mock.method(globalThis, "fetch", async () => Response.json([{ id: "rolling", text: "Analyst", descriptionPlain: "Analyze data.", additionalPlain: policy }]));
  const result = await retrieveLeverOpportunities(employer);
  assert.equal(result.ok, true);
  assert.deepEqual(result.opportunities[0].deadlineEvidence, { status: "rolling", supportingText: policy });
});

test("deadline ordering prioritizes upcoming dates, then ambiguous, rolling, unknown and past", () => {
  const texts = ["Apply by January 1, 2026.", "Starts June 1, 2027.", "Applications accepted on a rolling basis.", "Apply by March 1, 2027.", "Apply by January 15.", "Apply by January 1, 2027."];
  const sorted = texts.map(detectApplicationDeadline).sort((a,b) => compareDeadlines(a,b,"2026-12-08"));
  assert.deepEqual(sorted.map(e => e.supportingText), [texts[5], texts[3], texts[4], texts[2], null, texts[0]]);
  assert.equal(deadlineDate(detectApplicationDeadline("Apply by February 30, 2027.")), null);
  assert.equal(deadlineDate(detectApplicationDeadline("Apply by January 15.")), null);
});

test("provider retrieval limits concurrent requests and releases permits on failure", async (t) => {
  const { retrieveProviderOpportunities } = require("./providers");
  let active = 0;
  let peak = 0;
  let started = 0;
  const gate = Promise.withResolvers();
  t.mock.method(globalThis, "fetch", async () => {
    const index = started++;
    active++;
    peak = Math.max(peak, active);
    await gate.promise;
    active--;
    if (index === 0) throw new Error("Network failure");
    return Response.json([]);
  });
  const pending = Array.from({ length: 12 }, () => retrieveProviderOpportunities(employer));
  assert.equal(started, 5);
  gate.resolve();
  const results = await Promise.all(pending);
  assert.equal(peak, 5);
  assert.equal(started, 12);
  assert.equal(results.filter(r => !r.ok).length, 1);
  assert.equal(results.filter(r => r.ok).length, 11);
});

test("Greenhouse dispatch normalizes public board listings and extracts deadlines", async (t) => {
  const { retrieveProviderOpportunities } = require("./providers");
  const mock = t.mock.method(globalThis, "fetch", async () => Response.json({ jobs: [{
    id: 12345, title: "Data Intern", location: { name: "New York" },
    content: "&lt;p&gt;Apply by January 12, 2027.&lt;/p&gt;",
    absolute_url: "https://job-boards.greenhouse.io/example/jobs/12345",
  }] }));
  const result = await retrieveProviderOpportunities({ name: "Example", provider: "greenhouse", boardId: "example" });
  assert.equal(mock.mock.calls[0].arguments[0], "https://boards-api.greenhouse.io/v1/boards/example/jobs?content=true");
  assert.equal(result.ok, true);
  const job = result.opportunities[0];
  assert.equal(job.sourceProvider, "greenhouse");
  assert.equal(job.sourceId, "12345");
  assert.equal(job.location, "New York");
  assert.equal(job.description, "Apply by January 12, 2027.");
  assert.equal(job.deadlineEvidence.status, "explicit");
  assert.equal(job.workplaceType, null);
  assert.equal(job.listingCreatedAt, null);
});

test("Greenhouse verification accepts only trusted matching job URLs", async (t) => {
  const mock = t.mock.method(globalThis, "fetch", async () => new Response(null, { status: 200 }));
  const job = createOpportunity({ sourceProvider: "greenhouse", sourceId: "12345", applicationUrl: "https://job-boards.greenhouse.io/example/jobs/12345" });
  assert.equal((await verifyOpportunityAvailability(job)).status, "reachable");
  for (const applicationUrl of [
    "https://evil.example/jobs/12345",
    "https://job-boards.greenhouse.io/example/jobs/12346",
    "http://job-boards.greenhouse.io/example/jobs/12345",
    "https://jobs.lever.co/example/jobs/12345",
  ]) {
    assert.equal((await verifyOpportunityAvailability({ ...job, applicationUrl })).status, "inconclusive");
  }
  assert.equal(mock.mock.calls.length, 1);
  assert.equal(mock.mock.calls[0].arguments[1].redirect, "manual");
});

test("classification normalizes aliases and preserves uncertain workplace arrangements", () => {
  const { normalizeWorkplace, normalizeEmployment, inferWorkplace, inferEmployment } = require("./classification");
  assert.equal(normalizeWorkplace("In-person"), "on-site");
  assert.equal(normalizeWorkplace("Onsite"), "on-site");
  assert.equal(normalizeEmployment("full time"), "Full-time");
  assert.equal(inferWorkplace("Engineer", "New York, NY", null), null);
  assert.equal(inferWorkplace("Engineer", "New York (Hybrid)", null), "hybrid");
  assert.equal(inferWorkplace("Engineer", "Remote", "This role is hybrid."), null);
  assert.equal(inferEmployment("Software Engineering Intern", null), "Internship");
  assert.equal(inferEmployment("Engineer", "We mentor interns."), null);
});
test("unknown filters retain unclassified listings", () => {
  const unknown = createOpportunity({ workplaceType: null, employmentType: null, title: "Engineer" });
  const known = createOpportunity({ workplaceType: "In-person", employmentType: "Full-time" });
  assert.deepEqual(filterOpportunities([unknown, known], { workplaceType: "unknown" }), [unknown]);
  assert.deepEqual(filterOpportunities([unknown, known], { workplaceType: "on-site" }), [known]);
  assert.deepEqual(filterOpportunities([unknown, known], { employmentType: "unknown" }), [unknown]);
});

test("unified assessments enforce distinct qualifications and exact evidence", () => {
  const description = "SQL required. Experience with AWS preferred. Python required.";
  const profile = validProfile();
  const mutate = (edit, source = description, candidate = profile) => {
    const analysis = validAnalysis();
    edit(analysis);
    return validateOpportunityAnalysis(analysis, source, candidate);
  };
  assert.equal(mutate(a => { a.matchingSkillsAndExperience = []; }), null);
  assert.equal(mutate(a => { a.qualificationAssessments[0].classification = "mandatory"; }), null);
  assert.equal(mutate(a => { a.qualificationAssessments[0].jobExcerpt = " SQL required"; }), null);
  assert.equal(mutate(a => { a.qualificationAssessments[0].profileExcerpt = "SQL "; }), null);
  assert.equal(mutate(a => { a.qualificationAssessments[0].profileExcerpt = null; }), null);
  assert.equal(mutate(a => { a.qualificationAssessments[1].status = "potential-mismatch"; }), null);
  assert.equal(mutate(a => { a.qualificationAssessments[1].status = "partial"; }), null);
  assert.equal(mutate(a => { a.qualificationAssessments[0].status = "partial"; a.qualificationAssessments[0].profileExcerpt = "SQL"; })?.qualificationAssessments[0].status, "partial");
  assert.equal(mutate(a => { a.qualificationAssessments[1].status = "supported"; a.qualificationAssessments[1].profileExcerpt = "AWS"; }, description, {...profile, careerInterests: "AWS"}), null);
  assert.equal(mutate(a => { a.qualificationAssessments[1].status = "unknown"; a.qualificationAssessments[1].profileExcerpt = "SQL"; }), null);
  assert.equal(mutate(a => { a.qualificationAssessments.push({...a.qualificationAssessments[0], requirement: "sql"}); }), null);
  assert.equal(mutate(a => { a.qualificationAssessments.push({...a.qualificationAssessments[0], requirement: "SQL database"}); }), null);
  assert.equal(mutate(a => { a.otherDemonstratedStrengths.push({item: "SQL", profileExcerpt: "SQL", jobExcerpt: "SQL required"}); }), null);
  assert.equal(mutate(a => { a.otherDemonstratedStrengths.push({item: "SQL", profileExcerpt: "SQL", jobExcerpt: "Python required"}); })?.otherDemonstratedStrengths.length, 1);
  assert.equal(mutate(a => { a.otherDemonstratedStrengths.push({item: "SQL", profileExcerpt: "SQL", jobExcerpt: "Python required"}, {item: "sql", profileExcerpt: "SQL", jobExcerpt: "Python required"}); }), null);
  assert.equal(mutate(a => { a.qualificationAssessments[0].explanation = "Applications are open."; }), null);
  assert.equal(mutate(a => { a.otherDemonstratedStrengths.push({item: "This is a 90% match", profileExcerpt: "SQL", jobExcerpt: "Python required"}); }), null);
  assert.equal(mutate(a => { a.qualificationAssessments[0].profileExcerpt = "SQL"; }, "SQL required. Experience with AWS preferred." )?.qualificationAssessments[0].status, "supported");
});

test("Ashby dispatch retains listed jobs, normalizes fields, and excludes unlisted jobs", async (t) => {
  const { retrieveProviderOpportunities } = require("./providers");
  const id = "a1b2c3d4-1234-4abc-9def-123456789abc";
  const sourceUrl = `https://jobs.ashbyhq.com/halter/${id}`;
  const applyUrl = sourceUrl + "/application";
  const mock = t.mock.method(globalThis, "fetch", async () => Response.json({ apiVersion: "1", jobs: [
    { isListed: true, title: "Agricultural Data Intern", jobUrl: sourceUrl,
      applyUrl, location: "New York", secondaryLocations: [{ location: "Remote" }],
      workplaceType: "Hybrid", employmentType: "Intern", publishedAt: "2026-12-01T10:00:00Z",
      descriptionPlain: "Analyze soil data. Apply by January 12, 2027.",
      address: { postalAddress: { addressCountry: "USA" } } },
    { isListed: false, title: "Hidden", jobUrl: `https://jobs.ashbyhq.com/halter/hidden` },
  ] }));
  const result = await retrieveProviderOpportunities({ name: "Halter", provider: "ashby", boardId: "halter" });
  assert.equal(mock.mock.calls[0].arguments[0], "https://api.ashbyhq.com/posting-api/job-board/halter");
  assert.equal(mock.mock.calls[0].arguments[1].redirect, "error");
  assert.equal(result.ok, true);
  assert.equal(result.opportunities.length, 1);
  assert.deepEqual(result.opportunities[0], {
    sourceProvider: "ashby", boardId: "halter", sourceId: id,
    companyName: "Halter", title: "Agricultural Data Intern", location: "New York",
    additionalLocations: ["Remote"], country: "USA", employmentType: "Internship",
    employmentEvidence: { value: "Internship", origin: "provider", supportingText: "Internship", conflict: false },
    workplaceType: "hybrid", workplaceEvidence: { value: "hybrid", origin: "provider", supportingText: "hybrid", conflict: false }, listingCreatedAt: "2026-12-01T10:00:00Z",
    description: "Analyze soil data. Apply by January 12, 2027.",
    deadlineEvidence: { status: "explicit", supportingText: "Apply by January 12, 2027." },
    sourceUrl, applicationUrl: applyUrl,
  });
  assert.deepEqual(filterOpportunities([{ ...result.opportunities[0], industry: "Agriculture" }], { industry: "agriculture" }).map(j => j.sourceId), [id]);
  assert.deepEqual(filterOpportunities([{ ...result.opportunities[0], industry: "Agriculture" }], { industry: "Energy" }), []);
});

test("Ashby rejects mismatched board URLs but safely omits invalid application links", async (t) => {
  const id = "a1b2c3d4-1234-4abc-9def-123456789abc";
  const sourceUrl = `https://jobs.ashbyhq.com/halter/${id}`;
  const employer = { name: "Halter", provider: "ashby", boardId: "halter" };
  const mock = t.mock.method(globalThis, "fetch", async () => Response.json({ jobs: [
    { isListed: true, title: "Engineer", jobUrl: "https://jobs.ashbyhq.com/different/" + id },
  ] }));
  assert.equal((await retrieveAshbyOpportunities(employer)).ok, false);
  mock.mock.mockImplementation(async () => Response.json({ jobs: [
    { isListed: true, title: "Engineer", jobUrl: sourceUrl, applyUrl: "https://attacker.example/apply" },
  ] }));
  const safe = await retrieveAshbyOpportunities(employer);
  assert.equal(safe.ok, true);
  assert.equal(safe.opportunities.length, 1);
  assert.equal(safe.opportunities[0].applicationUrl, null);
  assert.equal(safe.opportunities[0].sourceUrl, sourceUrl);
  mock.mock.mockImplementation(async () => Response.json({ jobs: [
    { isListed: false, title: "Not public", jobUrl: sourceUrl },
  ] }));
  assert.deepEqual(await retrieveAshbyOpportunities(employer), { ok: true, opportunities: [] });
});

test("Ashby application verification is limited to trusted matching listing URLs", async (t) => {
  const id = "a1b2c3d4-1234-4abc-9def-123456789abc";
  const base = `https://jobs.ashbyhq.com/halter/${id}`;
  const mock = t.mock.method(globalThis, "fetch", async () => new Response(null, { status: 200 }));
  const job = createOpportunity({ sourceProvider: "ashby", boardId: "halter", sourceId: id,
    applicationUrl: base + "/application" });
  assert.equal((await verifyOpportunityAvailability(job)).status, "reachable");
  for (const url of [
    "https://attacker.example/halter/" + id, "http://jobs.ashbyhq.com/halter/" + id,
    "https://jobs.ashbyhq.com/halter/different/application",
    "https://jobs.ashbyhq.com/otherboard/" + id + "/application",
    "https://jobs.ashbyhq.com/halter/" + id + "/application/other",
    "https://jobs.ashbyhq.com/halter/" + id + "@attacker.example/application",
  ]) {
    assert.equal((await verifyOpportunityAvailability({ ...job, applicationUrl: url })).status, "inconclusive");
  }
  assert.equal(mock.mock.callCount(), 1);
  assert.equal(mock.mock.calls[0].arguments[1].redirect, "manual");
});

test("analysis request parser allows registered Ashby provider but not arbitrary sources", () => {
  assert.equal(parseAnalysisRequest({
    sourceProvider: "ashby", employer: "Halter",
    sourceId: "a1b2c3d4-1234-4abc-9def-123456789abc",
    profile: validProfile(),
  }).sourceProvider, "ashby");
  assert.equal(parseAnalysisRequest({
    sourceProvider: "unknown", employer: "Halter", sourceId: "id", profile: validProfile(),
  }), null);
});

test("analysis retries invalid model evidence once before accepting validated excerpts", async (t) => {
  configureGroq(t);
  const logs = captureErrors(t);
  const calls = [];
  const invalid = validAnalysis();
  invalid.qualificationAssessments[0].jobExcerpt = "invented evidence";
  const responses = [invalid, validAnalysis()];
  t.mock.method(globalThis, "fetch", async (_url, options) => {
    calls.push(JSON.parse(options.body));
    return Response.json({ choices: [{
      message: { content: JSON.stringify(responses.shift()) },
      finish_reason: "stop",
    }] });
  });
  const result = await analyzeOpportunity(
    createOpportunity({ description: "SQL required. Experience with AWS preferred" }), validProfile(),
  );
  assert.equal(result.ok, true);
  assert.deepEqual(result.analysis.supportingExcerpts,
    ["SQL required", "Experience with AWS preferred"]);
  assert.equal(calls.length, 2);
  assert.match(calls[1].messages[0].content, /Correct the previous attempt/);
  assert.deepEqual(logs, [[
    "[opportunity-analysis] Invalid Groq model output",
    { category: "job-excerpt-not-found",
      field: "qualificationAssessments.jobExcerpt", finishReason: "stop" },
  ]]);
});

test("client analysis response accepts Ashby only with matching trusted listing identity", async (t) => {
  const { requestAnalysis } = require("./request-analysis");
  const sourceId = "a1b2c3d4-1234-4abc-9def-123456789abc";
  const opportunity = { sourceProvider: "ashby", companyName: "Halter", sourceId };
  const response = {
    opportunity: { sourceProvider: "ashby", employer: "Halter", sourceId, title: "Data Intern" },
    deadlineEvidence: { status: "not-detected", supportingText: null },
    availabilityVerification: { status: "inconclusive", checkedAt: "2026-12-09T18:00:00.000Z" },
    analysis: { ...validAnalysis(),
      supportingExcerpts: ["SQL required", "Experience with AWS preferred"] },
  };
  const mock = t.mock.method(globalThis, "fetch", async () => Response.json(response));
  const accepted = await requestAnalysis(opportunity, "{}");
  assert.equal(accepted.status, "success");
  assert.equal(accepted.result.opportunity.sourceProvider, "ashby");
  mock.mock.mockImplementation(async () => Response.json({
    ...response, opportunity: { ...response.opportunity, sourceProvider: "lever" },
  }));
  const rejected = await requestAnalysis(opportunity, "{}");
  assert.equal(rejected.status, "error");
  assert.match(rejected.message, /didn.t match this listing/);
});


test("deadline parsing normalizes multiple employer-published date formats", () => {
  const examples = [
    ["Applications close on February 14, 2027.", "2027-02-14"],
    ["Application deadline: 2027-02-14", "2027-02-14"],
    ["Applications are due 02/14/2027.", "2027-02-14"],
    ["Apply before 14 February 2027.", "2027-02-14"],
    ["Last day to apply: Feb 14, 2027.", "2027-02-14"],
    ["Applications accepted through February 14th, 2027.", "2027-02-14"],
  ];
  for (const [description, date] of examples) {
    const evidence = detectApplicationDeadline(description);
    assert.equal(evidence.status, "explicit", description);
    assert.equal(deadlineDate(evidence), date, description);
    assert.equal(evidence.supportingText, description);
  }
});

test("deadline parsing rejects posting, start and impossible dates", () => {
  const descriptions = [
    "Published January 12, 2027. Internship starts June 1, 2027.",
    "Apply by completing the form. Orientation begins February 14, 2027.",
    "Application deadline: February 30, 2027.",
    "Please apply before 2027-02-30.",
    "Posted 2027-02-14.",
  ];
  for (const description of descriptions) {
    assert.deepEqual(detectApplicationDeadline(description), { status: "not-detected", supportingText: null }, description);
  }
  const yearless = detectApplicationDeadline("Apply by January 12.");
  assert.equal(yearless.status, "explicit");
  assert.equal(deadlineDate(yearless), null);
});

test("deadline categories and filtering preserve precision", () => {
  const { matchesDeadlineFilter } = require("./deadline");
  const priority = detectApplicationDeadline("Priority application deadline: February 14, 2027.");
  const conditional = detectApplicationDeadline("Apply by February 14, 2027 but the vacancy may close early.");
  const rolling = detectApplicationDeadline("Applications are reviewed on a rolling basis.");
  const filled = detectApplicationDeadline("The position will remain open until filled.");
  assert.equal(priority.status, "priority");
  assert.equal(conditional.status, "conditional");
  assert.equal(rolling.status, "rolling");
  assert.equal(filled.status, "open-until-filled");
  assert.equal(matchesDeadlineFilter(priority, "priority", "2026-12-09"), true);
  assert.equal(matchesDeadlineFilter(priority, "confirmed", "2026-12-09"), false);
  assert.equal(matchesDeadlineFilter(conditional, "conditional", "2026-12-09"), true);
  assert.equal(matchesDeadlineFilter(rolling, "rolling", "2026-12-09"), true);
  assert.equal(matchesDeadlineFilter(filled, "rolling", "2026-12-09"), true);
  assert.equal(matchesDeadlineFilter(rolling, "unknown", "2026-12-09"), false);
  const soon = detectApplicationDeadline("Apply by December 16, 2026.");
  assert.equal(matchesDeadlineFilter(soon, "closing-soon", "2026-12-09"), true);
  assert.equal(matchesDeadlineFilter(soon, "confirmed", "2026-12-09"), true);
  assert.equal(matchesDeadlineFilter(soon, "closing-soon", "2026-11-01"), false);
});


test("real employer phrasing distinguishes hard and conditional dates", () => {
  const byDate = detectApplicationDeadline("The application deadline for this role is January 31, 2027.");
  assert.equal(byDate.status, "explicit");
  assert.equal(deadlineDate(byDate), "2027-01-31");

  const untilFilled = detectApplicationDeadline("Application Deadline: January 15, 2027 or until filled.");
  assert.equal(untilFilled.status, "conditional");
  assert.equal(deadlineDate(untilFilled), "2027-01-15");

  const applyThrough = detectApplicationDeadline("Application deadline: We're accepting applications through January 15, 2027, and reviewing them weekly.");
  assert.equal(applyThrough.status, "explicit");
  assert.equal(deadlineDate(applyThrough), "2027-01-15");

  assert.equal(detectApplicationDeadline("Applications are reviewed by January 15, 2027.").status, "not-detected");
  assert.equal(detectApplicationDeadline("Program starts January 15, 2027.").status, "not-detected");
});

test("source registry includes vetted non-technical employers across industries", () => {
  const { EMPLOYERS } = require("./companies");
  const expected = [
    ["datasocietyresearchinstitute", "Nonprofit research"],
    ["cellsignalingtechnology79", "Life sciences"],
    ["edmentum", "Education technology"],
    ["planetlabs", "Earth observation"],
    ["samsungsemiconductor", "Semiconductors"],
    ["submittable", "Social impact software"],
  ];
  for (const [id, industry] of expected) {
    const source = EMPLOYERS.find(e => e.boardId === id);
    assert.equal(source.provider, "greenhouse");
    assert.equal(source.industry, industry);
    assert.equal(source.recruitmentSource, "https://job-boards.greenhouse.io/" + id);
  }
  assert.equal(new Set(EMPLOYERS.map(e => e.provider + ":" + e.boardId)).size, EMPLOYERS.length);
});


test("Greenhouse uses official per-job application_deadline when board list omits it", async t => {
  const { retrieveDiscoveryBoard } = require("./discovery-boards");
  const url = "https://boards-api.greenhouse.io/v1/boards/planetlabs/jobs?content=true";
  const detail = "https://boards-api.greenhouse.io/v1/boards/planetlabs/jobs/785001";
  const calls = [];
  t.mock.method(globalThis, "fetch", async requested => {
    calls.push(requested);
    if (requested === url) return Response.json({ jobs: [{
      id: 785001, title: "Data Fellow", content: "Work with geospatial datasets.",
      absolute_url: "https://job-boards.greenhouse.io/planetlabs/jobs/785001",
    }] });
    if (requested === detail) return Response.json({ id: 785001, application_deadline: "2027-02-17T07:59:00Z" });
    throw Error("Unexpected network endpoint: " + requested);
  });
  const employer = { name: "Planet", provider: "greenhouse", boardId: "planetlabs" };
  const first = await retrieveDiscoveryBoard(employer);
  assert.equal(first.ok, true);
  assert.equal(first.opportunities.length, 1);
  const evidence = first.opportunities[0].deadlineEvidence;
  assert.equal(evidence.status, "explicit");
  assert.equal(evidence.supportingText, "Greenhouse application_deadline (UTC): 2027-02-17T07:59:00Z");
  assert.equal(deadlineDate(evidence), "2027-02-17");
  const repeated = await retrieveDiscoveryBoard(employer);
  assert.deepEqual(repeated, first);
  assert.deepEqual(calls, [url, detail]);
});

test("Greenhouse ignores malformed official deadlines and preserves board text", async t => {
  const { retrieveGreenhouseOpportunities, greenhousePublishedDeadline } = require("./greenhouse");
  for (const malformed of ["2027-02-30T00:00:00Z", "2027-04-01", "tomorrow", {}, "2027-04-01T00:00:00+02:00"]) {
    assert.equal(greenhousePublishedDeadline(malformed), null);
  }
  t.mock.method(globalThis, "fetch", async () => Response.json({ jobs: [{
    id: 99221, title: "Research Fellow", content: "Apply by April 1, 2027.",
    absolute_url: "https://job-boards.greenhouse.io/example/jobs/99221",
    application_deadline: "bad-date",
  }] }));
  const response = await retrieveGreenhouseOpportunities({name:"Example",provider:"greenhouse",boardId:"example"});
  assert.equal(response.ok, true);
  assert.equal(response.opportunities[0].deadlineEvidence.status, "explicit");
  assert.equal(deadlineDate(response.opportunities[0].deadlineEvidence), "2027-04-01");
});

test("Greenhouse enrichment stays within bounded lookups even for large boards", async t => {
  const { enrichGreenhouseDeadlines } = require("./greenhouse");
  const opportunities = Array.from({length:100}, (_, i) => createOpportunity({
    sourceProvider: "greenhouse", boardId: "edmentum", sourceId: String(890000+i),
    deadlineEvidence: {status:"not-detected", supportingText:null},
  }));
  let lookups = 0;
  let peak = 0;
  let inFlight = 0;
  t.mock.method(globalThis, "fetch", async (url) => {
    assert.match(url, /^https:\/\/boards-api\.greenhouse\.io\/v1\/boards\/edmentum\/jobs\/\d+$/);
    lookups++;
    inFlight++;
    peak = Math.max(peak,inFlight);
    const id = Number(url.split("/").pop());
    await new Promise(resolve => setImmediate(resolve));
    inFlight--;
    return Response.json({id, application_deadline: "2027-02-14T12:00:00Z"});
  });
  const result = await enrichGreenhouseDeadlines({name:"Edmentum",provider:"greenhouse",boardId:"edmentum"},opportunities);
  assert.equal(result.length,100);
  assert.equal(lookups,80);
  assert.ok(peak <= 4);
  assert.equal(result.filter(o => o.deadlineEvidence.status === "explicit").length,80);
  assert.equal(result.filter(o => o.deadlineEvidence.status === "not-detected").length,20);
});

test("Greenhouse detail failure cannot remove a public board posting", async t => {
  const { enrichGreenhouseDeadlines } = require("./greenhouse");
  const original = createOpportunity({sourceProvider:"greenhouse", boardId:"submittable", sourceId:"999181",deadlineEvidence:{status:"not-detected",supportingText:null}});
  t.mock.method(globalThis,"fetch",async () => new Response(null,{status:429}));
  const actual = await enrichGreenhouseDeadlines({name:"Submittable",provider:"greenhouse",boardId:"submittable"},[original]);
  assert.deepEqual(actual,[original]);
});

test("classification evidence differentiates provider, title, description and conflicts", () => {
  const { classifyWorkplace, classifyEmployment, normalizeEmployment } = require("./classification");
  assert.equal(normalizeEmployment("FullTime"), "Full-time");
  assert.equal(normalizeEmployment("PartTime"), "Part-time");
  assert.equal(classifyWorkplace(null, "Partnership Manager, SMB - Hybrid (Indiana)", null, null).value, "hybrid");
  assert.equal(classifyWorkplace(null, "Software Engineer - Remote", null, null).value, "remote");
  assert.equal(classifyWorkplace(null, "Engineer - On-site", null, null).value, "on-site");
  assert.equal(classifyWorkplace(null, "Remote Sensing Engineer", null, null).value, null);
  assert.equal(classifyWorkplace(null, "Hybrid Cloud Engineer", null, null).value, null);
  assert.equal(classifyWorkplace(null, "Engineer", null, "Work arrangement: Hybrid.").origin, "description");
  assert.equal(classifyWorkplace(null, "Engineer", null, "Our company supports remote work.").value, null);
  assert.equal(classifyWorkplace(null, "Engineer", "Remote", "This role is hybrid.").conflict, true);
  assert.equal(classifyWorkplace("Remote", "Engineer - Hybrid", null, null).origin, "provider");
  assert.equal(classifyEmployment(null, "Summer 2027 Engineering Intern", null).value, "Internship");
  assert.equal(classifyEmployment(null, "Software Developer (Part-time)", null).value, "Part-time");
  assert.equal(classifyEmployment(null, "Internship Program Coordinator", null).value, null);
  assert.equal(classifyEmployment(null, "Contract Manager", null).value, null);
  assert.equal(classifyEmployment(null, "Engineer", "This is a full-time position.").value, "Full-time");
  assert.equal(classifyEmployment(null, "Engineer", "We offer full-time benefits.").value, null);
  assert.equal(classifyEmployment(null, "Engineer", "This is a full-time position. Job type: Part-time.").conflict, true);
});

test("classification evidence is attached internally for Lever while filters still use normalized values", async t => {
  t.mock.method(globalThis, "fetch", async () => Response.json([{
    id: "role-1", text: "Software Engineer - Remote", categories: { commitment: "FullTime", location: "Remote" },
    descriptionPlain: "Work arrangement: Remote.",
  }]));
  const result = await retrieveLeverOpportunities(employer);
  assert.equal(result.ok, true);
  const role = result.opportunities[0];
  assert.equal(role.employmentType, "Full-time");
  assert.equal(role.workplaceType, "remote");
  assert.equal(role.employmentEvidence.origin, "provider");
  assert.equal(role.workplaceEvidence.origin, "title");
  assert.deepEqual(filterOpportunities([role], { workplaceType: "remote" }), [role]);
});


test("fast discovery serves base listings while official deadline lookup continues", async t => {
  const { retrieveDiscoveryBoard, isDiscoveryBoardUpdating } = require("./discovery-boards");
  const employer = { name: "Cell Signaling Technology", provider: "greenhouse", boardId: "cellsignalingtechnology79" };
  let finish;
  const detail = new Promise(resolve => { finish = resolve; });
  t.mock.method(globalThis, "fetch", async url => {
    if (url.endsWith("?content=true")) return Response.json({ jobs: [{
      id: 823451, title: "Software Engineer", content: "Build tools with Python.",
      absolute_url: "https://job-boards.greenhouse.io/cellsignalingtechnology79/jobs/823451",
    }] });
    return detail;
  });
  try {
    const first = await retrieveDiscoveryBoard(employer, true);
    assert.equal(first.ok, true);
    assert.equal(first.opportunities[0].deadlineEvidence.status, "not-detected");
    assert.equal(isDiscoveryBoardUpdating(employer), true);
    const shared = await retrieveDiscoveryBoard(employer, true);
    assert.deepEqual(shared, first);
    const completed = retrieveDiscoveryBoard(employer);
    finish(Response.json({ id: 823451, application_deadline: "2027-03-05T12:00:00Z" }));
    const refreshed = await completed;
    assert.equal(refreshed.opportunities[0].deadlineEvidence.status, "explicit");
    assert.equal(isDiscoveryBoardUpdating(employer), false);
  } finally { finish(Response.json({ id: 823451 })); }
});


test("Samsung application-form deadline uses exact published text, not unrelated dates", async t => {
  const { greenhouseFormDeadline, readOfficialDeadline } = require("./greenhouse");
  assert.equal(greenhouseFormDeadline("<p>Start date February 15, 2027</p>"), null);
  assert.equal(greenhouseFormDeadline("<script>The application deadline for this role is March 1, 2027</script>"), null);
  const phrase = "The application deadline for this role is February 15, 2027";
  const listing = greenhouseFormDeadline("<div>Applicant form</div><p>" + phrase + "</p>");
  assert.equal(deadlineDate(listing), "2027-02-15");
  const urls = [];
  t.mock.method(globalThis, "fetch", async url => {
    urls.push(url);
    return url.includes("boards-api.greenhouse.io") ? Response.json({ id: 8207418003 }) : new Response("<p>" + phrase + "</p>");
  });
  const result = await readOfficialDeadline("samsungsemiconductor", "8207418003");
  assert.equal(deadlineDate(result), "2027-02-15");
  assert.equal(urls[1], "https://job-boards.greenhouse.io/samsungsemiconductor/jobs/8207418003");
});
