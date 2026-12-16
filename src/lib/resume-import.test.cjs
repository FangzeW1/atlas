/* eslint-disable @typescript-eslint/no-require-imports */
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { readFileSync } = require("node:fs");
const { deflateSync, deflateRawSync } = require("node:zlib");
const ts = require("typescript");

require.extensions[".ts"] = (module, filename) => {
  const { outputText } = ts.transpileModule(readFileSync(filename, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  module._compile(outputText, filename);
};

const {
  extractPdf, extractDocx, normalizeResumeText, redactResume, validateResumeExtraction, extractResumeLocally,
} = require("./resume-import.ts");

test("redacts contact details and refuses excessively long or unreadable text", () => {
  const redacted = redactResume("Jane Doe\njane@example.org\n+1 (201) 555-0133 https://github.com/example 123-45-6789");
  for (const secret of ["Jane Doe", "jane@example.org", "201", "github.com", "123-45-6789"])
    assert.equal(redacted.includes(secret), false);
  assert.throws(() => normalizeResumeText("short"), /no_readable_text/);
  assert.throws(() => normalizeResumeText("x".repeat(14001)), /text_too_long/);
});

test("evidence checks reject hallucinated skills and invalid career quotations", () => {
  const source = "Skills: Python, TypeScript. Education: Bachelor of Science in IT. Built a web application using React.";
  const good = {
    skills: [{ value: "Python", quote: "Skills: Python, TypeScript" }],
    education: [{ value: "Bachelor of Science in IT", quote: "Bachelor of Science in IT" }],
    experience: [{ value: "Built a web application", quote: "Built a web application using React" }],
    careerInterests: [{ value: "Web development", quote: "Built a web application using React" }],
  };
  assert.deepEqual(validateResumeExtraction(good, source), good);
  assert.equal(validateResumeExtraction({ ...good, skills: [{ value: "AWS", quote: good.skills[0].quote }] }, source), null);
  assert.equal(validateResumeExtraction({ ...good, careerInterests: [{ value: "Cloud", quote: "fiction" }] }, source), null);
  assert.equal(validateResumeExtraction({ ...good, experience: [{ value: "Invented", quote: "Built a web application using React" }] }, source), null);
  assert.equal(validateResumeExtraction({ ...good, education: Array(6).fill(good.education[0]) }, source), null);
});

function makePdf(text) {
  const body = Buffer.from("BT /F1 12 Tf 40 700 Td (" + text + ") Tj ET");
  const compressed = deflateSync(body);
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    Buffer.concat([Buffer.from("<< /Length " + compressed.length + " /Filter /FlateDecode >>\nstream\n"), compressed, Buffer.from("\nendstream")]),
  ];
  const chunks = [Buffer.from("%PDF-1.4\n")];
  const offsets = [0];
  let offset = chunks[0].length;
  for (let i = 0; i < objects.length; i++) {
    offsets.push(offset);
    const item = Buffer.concat([Buffer.from((i + 1) + " 0 obj\n"), Buffer.isBuffer(objects[i]) ? objects[i] : Buffer.from(objects[i]), Buffer.from("\nendobj\n")]);
    chunks.push(item);
    offset += item.length;
  }
  const xref = offset;
  chunks.push(Buffer.from("xref\n0 " + (objects.length + 1) + "\n0000000000 65535 f \n" +
    offsets.slice(1).map(n => String(n).padStart(10, "0") + " 00000 n \n").join("") +
    "trailer\n<< /Size " + (objects.length + 1) + " /Root 1 0 R >>\nstartxref\n" + xref + "\n%%EOF\n"));
  return Buffer.concat(chunks);
}

test("extracts actual PDF page text without OCR", async () => {
  assert.match(await extractPdf(makePdf("Python and TypeScript experience developing applications")), /Python and TypeScript/);
  await assert.rejects(() => extractPdf(Buffer.from("not a pdf")), /invalid_file/);
  await assert.rejects(() => extractPdf(Buffer.from("%PDF-1.4 /Encrypt hello")), /encrypted_pdf/);
});

function makeDocx(text) {
  const xml = Buffer.from('<?xml version="1.0"?><w:document xmlns:w="urn:word"><w:body><w:p><w:r><w:t>' +
    text + '</w:t></w:r></w:p></w:body></w:document>');
  const name = Buffer.from("word/document.xml");
  const zip = deflateRawSync(xml);
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(8, 8);
  local.writeUInt32LE(zip.length, 18);
  local.writeUInt32LE(xml.length, 22);
  local.writeUInt16LE(name.length, 26);
  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0);
  central.writeUInt16LE(8, 10);
  central.writeUInt32LE(zip.length, 20);
  central.writeUInt32LE(xml.length, 24);
  central.writeUInt16LE(name.length, 28);
  const offset = local.length + name.length + zip.length;
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(1, 8);
  end.writeUInt16LE(1, 10);
  end.writeUInt32LE(central.length + name.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([local, name, zip, central, name, end]);
}

test("reads DOCX paragraphs without unzipping files to disk", () => {
  assert.match(extractDocx(makeDocx("Web &amp; cloud development with Python")), /Web & cloud development/);
  assert.throws(() => extractDocx(Buffer.from("fake")), /invalid_file/);
  const zipBomb = makeDocx("a".repeat(251000));
  assert.throws(() => extractDocx(zipBomb), /file_too_complex/);
});

test("basic extraction recognizes resume sections, does not invent skills or infer interests", () => {
  const text = redactResume("Jane Doe\njane@example.org\nTECHNICAL SKILLS\nPython, JavaScript, SQL\nEDUCATION\nBachelor of Science in Information Technology\nPROJECTS\nDeveloped a Next.js website using Docker.");
  const result = extractResumeLocally(text);
  assert.ok(result);
  assert.ok(result.skills.some(item => item.value === "JavaScript"));
  assert.ok(!result.skills.some(item => item.value === "Java"));
  assert.ok(result.education.some(item => item.value.includes("Information Technology")));
  assert.ok(result.experience.some(item => item.value.includes("Next.js")));
  assert.deepEqual(result.careerInterests, []);
  assert.deepEqual(validateResumeExtraction(result, text), result);
  assert.doesNotMatch(JSON.stringify(result), /Jane Doe|jane@example.org/);
});
