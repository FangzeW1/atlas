/* eslint-disable @typescript-eslint/no-require-imports */
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { test } = require("node:test");
const { createElement } = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const ts = require("typescript");

function loadTypescript(module, filename) {
  const { outputText } = ts.transpileModule(readFileSync(filename, "utf8"), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
    },
  });
  module._compile(outputText, filename);
}

require.extensions[".ts"] = loadTypescript;
require.extensions[".tsx"] = loadTypescript;

const { analysisRequestLimits, prepareCareerProfile, serializeAnalysisRequest } = require("./career-profile.ts");
const { parseAnalysisRequest } = require("./opportunity-analysis.ts");
const { requestAnalysis } = require("./request-analysis.ts");
const { AnalysisResult } = require("../app/analysis-result.tsx");
const { CareerProfileForm } = require("../app/career-profile-form.tsx");

const opportunity = { sourceProvider: "lever", companyName: "Duetti", sourceId: "listing-a" };
const draft = { careerInterests: "  IT support  ", skills: " SQL, , Python  ,", experience: " Help desk ", education: " " };
const report = {
  opportunity: { sourceProvider: "lever", employer: "Duetti", sourceId: "listing-a", title: "Support Engineer" },
  deadlineEvidence: { status: "explicit", supportingText: "Apply by December 20, 2026." },
  availabilityVerification: { status: "reachable", checkedAt: "2026-12-05T12:00:00.000Z", httpStatus: 200 },
  analysis: {
    careerAlignmentExplanation: "The role aligns with the profile.",
    qualificationAssessments: [
      { requirement: "Ticket handling", classification: "required", status: "unknown", jobExcerpt: "Respond to customer tickets.", profileExcerpt: null, explanation: "The profile does not establish ticket handling." },
      { requirement: "Cloud support", classification: "preferred", status: "unknown", jobExcerpt: "Cloud support preferred.", profileExcerpt: null, explanation: "Cloud support is not established." },
    ],
    otherDemonstratedStrengths: [{ item: "Database skills", profileExcerpt: "SQL", jobExcerpt: "Use  SQL\nwith production data." }],
    importantUncertainties: ["Training is unspecified."],
    supportingExcerpts: ["Use  SQL\nwith production data."],
  },
};

test("profile conversion trims text and skills and sends the existing request contract", () => {
  const expected = { careerInterests: "IT support", skills: ["SQL", "Python"], experience: "Help desk" };
  const { profile } = prepareCareerProfile(draft);
  assert.deepEqual(profile, expected);
  assert.deepEqual(parseAnalysisRequest(JSON.parse(serializeAnalysisRequest(opportunity, profile))), {
    sourceProvider: "lever", employer: "Duetti", sourceId: "listing-a", profile: expected,
  });
});

test("profile input respects required, field, skill and encoded body limits", () => {
  const invalid = [
    { careerInterests: "x".repeat(analysisRequestLimits.careerInterests + 1) },
    { skills: Array(analysisRequestLimits.skillCount + 1).fill("SQL").join(",") },
    { skills: "x".repeat(analysisRequestLimits.skillLength + 1) },
    { experience: "x".repeat(analysisRequestLimits.experience + 1) },
    { education: "x".repeat(analysisRequestLimits.education + 1) },
  ];
  for (const fields of invalid) assert.ok(prepareCareerProfile({ ...draft, ...fields }).error);

  const { profile } = prepareCareerProfile({ ...draft, experience: "語".repeat(2_000), education: "語".repeat(1_500), careerInterests: "語".repeat(1_000) });
  assert.ok(profile);
  assert.equal(serializeAnalysisRequest(opportunity, profile), null);
});

test("career profile explains how to use the listing analysis after the fields", () => {
  const markup = renderToStaticMarkup(createElement(CareerProfileForm, { draft, onChange() {} }));
  const guidance = "Fill in any profile field to use <strong>Analyze relevance</strong> for a detailed AI assessment.";
  assert.ok(markup.includes(guidance));
  assert.ok(markup.indexOf(guidance) > markup.lastIndexOf("</textarea>"));
});

test("analysis rendering preserves excerpts and separates AI interpretation from independent evidence", () => {
  const markup = renderToStaticMarkup(createElement(AnalysisResult, { result: report }));
  assert.match(markup, /Opportunity analysis.*Career alignment.*Qualification assessment.*Other demonstrated strengths.*Points to clarify.*Independent application evidence/s);
  assert.match(markup, /<blockquote>Use  SQL\nwith production data\.<\/blockquote>/);
  assert.match(markup, /Not established by your profile/);
  assert.match(markup, /Independent application evidence.*Apply by December 20, 2026\..*HTTP .*200.*Page checks confirm reachability/s);
});

test("analysis client rejects results for another listing and honors rate-limit retry timing", async (context) => {
  const mock = context.mock.method(globalThis, "fetch", async () => Response.json(report));
  const { profile } = prepareCareerProfile(draft);
  const body = serializeAnalysisRequest(opportunity, profile);
  assert.deepEqual(await requestAnalysis(opportunity, body), { status: "success", result: report });
  assert.equal(mock.mock.calls[0].arguments[0], "/api/opportunities/analyze");
  assert.equal(mock.mock.calls[0].arguments[1].body, body);

  mock.mock.mockImplementation(async () => Response.json({
    ...report, opportunity: { ...report.opportunity, sourceId: "listing-b" },
  }));
  assert.deepEqual(await requestAnalysis(opportunity, body), {
    status: "error", message: "The analysis didn’t match this listing. Try again.",
  });

  mock.mock.mockImplementation(async () => Response.json(
    { error: "analysis_busy" },
    { status: 429, headers: { "Retry-After": "15" } },
  ));
  assert.deepEqual(await requestAnalysis(opportunity, body), {
    status: "error", message: "AI analysis is busy.", retryAfter: 15,
  });
});

test("analysis client rejects incomplete, legacy, and contradictory result structures", async (context) => {
  const { profile } = prepareCareerProfile(draft);
  const body = serializeAnalysisRequest(opportunity, profile);
  const mock = context.mock.method(globalThis, "fetch", async () => Response.json(report));
  const invalid = [
    null,
    {},
    { ...report, analysis: { ...report.analysis, qualificationAssessments: undefined } },
    { ...report, analysis: { ...report.analysis, matchingSkillsAndExperience: [], qualificationAssessments: undefined } },
    { ...report, analysis: { ...report.analysis, qualificationAssessments: [{ ...report.analysis.qualificationAssessments[0], status: "supported" }] } },
    { ...report, analysis: { ...report.analysis, qualificationAssessments: [{ ...report.analysis.qualificationAssessments[0], profileExcerpt: "SQL" }] } },
    { ...report, analysis: { ...report.analysis, qualificationAssessments: [report.analysis.qualificationAssessments[0], report.analysis.qualificationAssessments[0]] } },
    { ...report, availabilityVerification: { status: "reachable", checkedAt: "not a timestamp" } },
  ];
  for (const payload of invalid) {
    mock.mock.mockImplementation(async () => Response.json(payload));
    assert.deepEqual(await requestAnalysis(opportunity, body), {
      status: "error",
      message: "The analysis response had an unexpected format. Try again.",
    });
  }
});

test("qualification cards distinguish supported, partial, unknown and potential mismatch", () => {
  const statuses = ["supported", "partial", "unknown", "potential-mismatch"];
  const classifications = ["required", "preferred", "unspecified", "required"];
  const example = {
    ...report,
    analysis: {
      ...report.analysis,
      qualificationAssessments: statuses.map((status, index) => ({
        requirement: `Qualification ${index + 1}`,
        classification: classifications[index],
        status,
        jobExcerpt: `Listing evidence ${index + 1}`,
        profileExcerpt: status === "unknown" ? null : `Profile evidence ${index + 1}`,
        explanation: `Explanation ${index + 1}`,
      })),
    },
  };
  const markup = renderToStaticMarkup(createElement(AnalysisResult, { result: example }));
  assert.match(markup, /Required · Supported match/);
  assert.match(markup, /Preferred · Partially supported/);
  assert.match(markup, /Requirement not classified · Not established by your profile/);
  assert.match(markup, /Required · Potential mismatch/);
  assert.doesNotMatch(markup, /Conflicting assessment/);
  for (let index = 1; index <= 4; index++) {
    assert.match(markup, new RegExp(`Listing evidence ${index}`));
    assert.match(markup, new RegExp(`Explanation ${index}`));
  }
  assert.doesNotMatch(markup, /Profile evidence 3/);
});


test("any single meaningful profile field enables listing analysis; all-empty profiles are rejected", () => {
  const blank = { careerInterests: "", skills: "", experience: "", education: "" };
  for (const field of Object.keys(blank)) {
    const prepared = prepareCareerProfile({ ...blank, [field]: "Python" });
    assert.ok(prepared.profile, field);
    const body = JSON.parse(serializeAnalysisRequest(opportunity, prepared.profile));
    assert.ok(parseAnalysisRequest(body), field);
    if (field !== "careerInterests") assert.equal(prepared.profile.careerInterests, "");
    assert.ok(parseAnalysisRequest({ ...body, profile: { [field]: field === "skills" ? ["Python"] : "Python" } }), field);
  }
  assert.ok(prepareCareerProfile(blank).error);
  assert.ok(prepareCareerProfile({ ...blank, skills: " , , ", education: " " }).error);
  const request = { sourceProvider: "lever", employer: "Duetti", sourceId: "listing-a" };
  assert.equal(parseAnalysisRequest({ ...request, profile: { careerInterests: " ", skills: [], experience: " ", education: "" } }), null);
  assert.equal(parseAnalysisRequest({ ...request, profile: {} }), null);
  assert.equal(parseAnalysisRequest({ ...request, profile: { skills: ["Python"], careerInterests: null } }), null);
});


test("resume shortcut can render the import controls open without requiring a resume", () => {
  const markup = renderToStaticMarkup(createElement(CareerProfileForm, { draft, onChange() {}, resumeOpen: true, onResumeOpenChange() {} }));
  assert.match(markup, /id="resume-import-toggle"[^>]*aria-expanded="true"/);
  assert.match(markup, /Import and personalize results/);
  assert.match(markup, /Career interests \(optional\)/);
});
