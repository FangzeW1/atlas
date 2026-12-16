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
const { mergeResumeProfile } = require("./resume-profile.ts");
const draft = { skills: "Python", education: "Existing degree", experience: "", careerInterests: "Web development" };
const item = value => ({ value, quote: value });
const extraction = { skills: [item("python"), item("SQL")], education: [item("New degree")], experience: [item("Built applications")], careerInterests: [item("Inferred interest")] };
test("automatic import merges skills and fills empty fields without changing declared interests", () => {
  assert.deepEqual(mergeResumeProfile(draft, extraction, false), { skills: "Python, SQL", education: "Existing degree", experience: "Built applications", careerInterests: "Web development" });
  assert.equal(draft.experience, "");
});
test("explicit replacement never clears fields missing from the resume", () => {
  assert.deepEqual(mergeResumeProfile(draft, { ...extraction, education: [] }, true), { skills: "python, SQL", education: "Existing degree", experience: "Built applications", careerInterests: "Web development" });
});


test("import strips decorative separator lines without changing the underlying details", () => {
  const blank = { skills: "", education: "", experience: "", careerInterests: "" };
  const value = { skills: [], education: [item("-------\nBachelor of Science")], experience: [item("──────"), item("Built applications\n________")], careerInterests: [] };
  const merged = mergeResumeProfile(blank, value, false);
  assert.equal(merged.education, "Bachelor of Science");
  assert.equal(merged.experience, "Built applications");
});
