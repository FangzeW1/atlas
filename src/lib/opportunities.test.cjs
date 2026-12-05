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
const { detectApplicationDeadline } = require("./deadline");
const { retrieveLeverOpportunities } = require("./lever");
const { filterOpportunities } = require("./opportunities");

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
