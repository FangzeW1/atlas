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
const { indexOpportunities, profileTerms, rankOpportunities } = require("./profile-ranking.ts");
const empty = { careerInterests: "", skills: "", experience: "", education: "" };
const job = (sourceId, title, description = null, industry = "Technology") => ({ sourceId, title, description, industry });
const rank = (jobs, draft) => rankOpportunities(indexOpportunities(jobs), profileTerms({ ...empty, ...draft }));

test("ranks all listings before pagination and retains unrelated cross-industry jobs", () => {
  const jobs = Array.from({ length: 25 }, (_, i) => job(String(i), "Sales representative"));
  const match = job("26", "Python Data Engineer", "SQL and Python required", "Agriculture");
  jobs.push(match);
  const result = rank(jobs, { skills: "Python, SQL" });
  assert.equal(result[0].opportunity, match);
  assert.deepEqual(result[0].matchedTerms, ["Python", "SQL"]);
  assert.equal(result.length, jobs.length);
  assert.equal(result.at(-1).score, 0);
  assert.deepEqual(jobs.slice(0, 2).map(o => o.sourceId), ["0", "1"]);
});

test("whole words, multiword skills and technical punctuation are respected", () => {
  const jobs = [
    job("false", "JavaScript Engineer", "No relevant tools"),
    job("java", "Java Engineer", "Java required"),
    job("cpp", "C++ developer", "C# and .NET"),
    job("phrase", "Database administrator", "Machine learning and Node.js"),
    job("partial", "Machine operator", "Learning resources"),
  ];
  assert.equal(rank(jobs, { skills: "Java" })[0].opportunity.sourceId, "java");
  assert.equal(rank(jobs, { skills: "Java" }).find(e => e.opportunity.sourceId === "false").score, 0);
  assert.equal(rank(jobs, { skills: "C++, C#, .NET" })[0].opportunity.sourceId, "cpp");
  assert.equal(rank(jobs, { skills: "machine learning, NodeJS" })[0].opportunity.sourceId, "phrase");
  assert.equal(rank(jobs, { skills: "machine learning" }).find(e => e.opportunity.sourceId === "partial").score, 0);
});

test("title matches outweigh repeated description mentions; unique skills count once", () => {
  const jobs = [job("description", "Account representative", "SQL ".repeat(100)), job("title", "SQL Engineer")];
  const single = rank(jobs, { skills: "SQL" });
  assert.equal(single[0].opportunity.sourceId, "title");
  assert.deepEqual(rank(jobs, { skills: "SQL, sql, SQL" }).map(e => e.score), single.map(e => e.score));
});

test("experience, education and interests work without an explicit career-interest field", () => {
  const jobs = [job("other", "Sales"), job("education", "Cybersecurity analyst"), job("experience", "Docker engineer"), job("interests", "IT Support specialist")];
  assert.equal(rank(jobs, { education: "Bachelor of Science in cybersecurity" })[0].opportunity.sourceId, "education");
  assert.equal(rank(jobs, { experience: "Developed and deployed Docker containers" })[0].opportunity.sourceId, "experience");
  assert.equal(rank(jobs, { careerInterests: "IT support" })[0].opportunity.sourceId, "interests");
});

test("empty or unmatched terms preserve the original deadline order", () => {
  const jobs = [job("two", "Sales"), job("one", "Account Manager")];
  for (const draft of [empty, { ...empty, skills: "Rust" }, { ...empty, experience: "I worked with the team" }]) {
    const ranked = rank(jobs, draft);
    assert.deepEqual(ranked.map(e => e.opportunity), jobs);
    assert.ok(ranked.every(e => e.score === 0));
  }
});
