import { inflateRawSync } from "node:zlib";

export const resumeLimits = {
  fileBytes: 1_500_000,
  textChars: 14_000,
  extractedBytes: 250_000,
  responseBytes: 32_000,
} as const;

const entities: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ",
};
function xmlDecode(s: string) {
  return s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi, (full, key: string) => {
    if (key[0] === "#") {
      const n = key[1]?.toLowerCase() === "x" ? parseInt(key.slice(2), 16) : parseInt(key.slice(1), 10);
      return n > 0 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : "";
    }
    return entities[key.toLowerCase()] ?? full;
  });
}
/**
 * PDF.js decodes embedded-font character maps that raw stream parsing misses.
 * Extract text only; do not render pages or execute embedded PDF scripting.
 */
export async function extractPdf(buffer: Buffer): Promise<string> {
  if (!buffer.subarray(0, 8).toString("latin1").startsWith("%PDF-")) throw new Error("invalid_file");
  if (/\/Encrypt\b/.test(buffer.toString("latin1"))) throw new Error("encrypted_pdf");
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  let loadingTask: ReturnType<typeof getDocument> | undefined;
  let document: Awaited<ReturnType<typeof getDocument>["promise"]> | undefined;
  try {
    loadingTask = getDocument({
      data: new Uint8Array(buffer),
      useSystemFonts: false,
      disableFontFace: true,
      enableXfa: false,
      stopAtErrors: true,
    });
    document = await loadingTask.promise;
    if (document.numPages > 8) throw new Error("file_too_complex");
    const lines: string[] = [];
    let total = 0;
    for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber++) {
      const page = await document.getPage(pageNumber);
      try {
        const content = await page.getTextContent();
        let line = "";
        let previousY: number | undefined;
        for (const item of content.items) {
          if (!("str" in item) || !item.str) continue;
          const y = item.transform[5];
          if (line && previousY !== undefined && Math.abs(y - previousY) > 3) {
            lines.push(line.trim());
            line = "";
          }
          line += (line ? " " : "") + item.str;
          previousY = y;
          if (item.hasEOL) {
            lines.push(line.trim());
            line = "";
          }
          total += item.str.length;
          if (total > resumeLimits.extractedBytes) throw new Error("file_too_complex");
        }
        if (line.trim()) lines.push(line.trim());
      } finally { page.cleanup(); }
    }
    return lines.filter(Boolean).join("\n");
  } catch (error) {
    if (error instanceof Error && error.message === "file_too_complex") throw error;
    if (error instanceof Error && /password|encrypted/i.test(error.name + " " + error.message)) {
      throw new Error("encrypted_pdf");
    }
    throw new Error("pdf_extraction_failed");
  } finally {
    try {
      if (loadingTask) await loadingTask.destroy();
    } catch { /* Preserve the original PDF extraction error. */ }
  }
}
export function extractDocx(buffer: Buffer) {
  // Read central directory; never extract the archive to disk or follow paths.
  const eocd = buffer.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (eocd < 0 || eocd + 22 > buffer.length) throw new Error("invalid_file");
  const entries = buffer.readUInt16LE(eocd + 10);
  if (entries > 250) throw new Error("file_too_complex");
  let cursor = buffer.readUInt32LE(eocd + 16);
  for (let i = 0; i < entries; i++) {
    if (cursor + 46 > buffer.length || buffer.readUInt32LE(cursor) !== 0x02014b50) throw new Error("invalid_file");
    const method = buffer.readUInt16LE(cursor + 10);
    const compressed = buffer.readUInt32LE(cursor + 20);
    const uncompressed = buffer.readUInt32LE(cursor + 24);
    const nameLen = buffer.readUInt16LE(cursor + 28);
    const extraLen = buffer.readUInt16LE(cursor + 30);
    const commentLen = buffer.readUInt16LE(cursor + 32);
    const offset = buffer.readUInt32LE(cursor + 42);
    const name = buffer.subarray(cursor + 46, cursor + 46 + nameLen).toString("utf8");
    cursor += 46 + nameLen + extraLen + commentLen;
    if (name !== "word/document.xml") continue;
    if (uncompressed > resumeLimits.extractedBytes || compressed > resumeLimits.fileBytes ||
      offset + 30 > buffer.length || buffer.readUInt32LE(offset) !== 0x04034b50) throw new Error("file_too_complex");
    const start = offset + 30 + buffer.readUInt16LE(offset + 26) + buffer.readUInt16LE(offset + 28);
    if (start + compressed > buffer.length) throw new Error("invalid_file");
    const source = buffer.subarray(start, start + compressed);
    const xml = method === 0 ? source : method === 8
      ? inflateRawSync(source, { maxOutputLength: resumeLimits.extractedBytes })
      : null;
    if (!xml || xml.length !== uncompressed) throw new Error("invalid_file");
    const body = xml.toString("utf8");
    if (!/<w:document\b/.test(body)) throw new Error("invalid_file");
    return body.replace(/<\/w:p>/g, "\n").replace(/<w:tab\s*\/>/g, " ")
      .replace(/<w:br\s*\/>/g, "\n").replace(/<[^>]*>/g, "")
      .replace(/&(?:#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi, (s) => xmlDecode(s));
  }
  throw new Error("invalid_file");
}
export function normalizeResumeText(raw: string) {
  const cleaned = raw.replace(/\0/g, "").replace(/\r\n?/g, "\n").replace(/[^\S\n]+/g, " ").trim();
  if (cleaned.length < 60) throw new Error("no_readable_text");
  if (cleaned.length > resumeLimits.textChars) throw new Error("text_too_long");
  return cleaned;
}
export function redactResume(raw: string) {
  const lines = raw.split(/\r?\n/);
  const header = lines[0]?.trim() ?? "";
  if (/^[A-Z][a-zA-Z\x27-]+(?:\s+[A-Z][a-zA-Z\x27-]+){1,3}$/.test(header) &&
      lines.slice(1, 5).some((line) => /@|(?:\+?1[\s.-]?)?\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}|https?:\/\//i.test(line))) {
    lines[0] = "[NAME]";
  }
  return lines.join("\n")
    .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, "[EMAIL]")
    .replace(/(?:\+?1[\s.-]?)?\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}\b/g, "[PHONE]")
    .replace(/\bhttps?:\/\/[^\s)]+/gi, "[URL]")
    .replace(/\b(?:linkedin\.com|github\.com)\/[^\s)]+/gi, "[PROFILE LINK]")
    .replace(/\b\d{1,5}\s+[\w .'-]{2,45}\s+(?:Street|St|Avenue|Ave|Road|Rd|Drive|Dr|Boulevard|Blvd|Lane|Ln)\b\.?/gi, "[ADDRESS]")
    .replace(/\b\d{3}-\d{2}-\d{4}\b/g, "[IDENTIFIER]")
    .replace(/^(?:name|address|phone|email|date of birth|dob)\s*:\s*.*$/gim, "[PERSONAL DETAILS]");
}
export type ResumeItem = { value: string; quote: string };
export type ResumeExtraction = {
  skills: ResumeItem[];
  education: ResumeItem[];
  experience: ResumeItem[];
  careerInterests: ResumeItem[];
};
function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}
export function validateResumeExtraction(candidate: unknown, source: string): ResumeExtraction | null {
  if (!record(candidate)) return null;
  const result: ResumeExtraction = { skills: [], education: [], experience: [], careerInterests: [] };
  const caps = { skills: 30, education: 5, experience: 5, careerInterests: 5 };
  for (const key of Object.keys(caps) as (keyof ResumeExtraction)[]) {
    const items = candidate[key];
    if (!Array.isArray(items) || items.length > caps[key]) return null;
    const seen = new Set<string>();
    for (const item of items) {
      if (!record(item) || typeof item.value !== "string" || typeof item.quote !== "string") return null;
      const value = item.value.trim();
      const quote = item.quote.trim();
      if (!value || !quote || value.length > (key === "skills" ? 120 : 280) || quote.length > 350 ||
        !source.includes(quote) || (key !== "careerInterests" && !quote.toLowerCase().includes(value.toLowerCase()))) return null;
      if (seen.has(value.toLowerCase())) continue;
      seen.add(value.toLowerCase());
      result[key].push({ value, quote });
    }
  }
  return result;
}
export function suggestedDraft(extraction: ResumeExtraction) {
  return {
    skills: extraction.skills.map((i) => i.value).join(", "),
    education: extraction.education.map((i) => i.value).join("\n"),
    experience: extraction.experience.map((i) => i.value).join("\n"),
    careerInterests: extraction.careerInterests.map((i) => i.value).join(", "),
  };
}

// A conservative, extractive fallback for unavailable AI. All values and quotes
// are copied from redacted text, never inferred; users explicitly authorize applying them and can edit or undo.
export function extractResumeLocally(source: string): ResumeExtraction | null {
  const output: ResumeExtraction = { skills: [], education: [], experience: [], careerInterests: [] };
  const vocabulary = /(?<![\p{L}\p{N}_])(?:C\+\+|C#|\.NET|JavaScript|TypeScript|Node\.js|Next\.js|React(?:\.js)?|Vue(?:\.js)?|Python|Java|HTML5?|CSS3?|SQL|PostgreSQL|MySQL|SQLite|MongoDB|LanceDB|Django|Flask|FastAPI|Docker|Kubernetes|Traefik|Linux|GitHub(?: Actions)?|Git|AWS|Azure|Google Cloud|REST(?: APIs?)?|GraphQL|PowerShell|Bash|Excel|Tableau|Power BI|TensorFlow|PyTorch|RAG|machine learning|data analysis|project management|customer service|technical support)(?![\p{L}\p{N}_])/giu;
  function add(key: keyof ResumeExtraction, value: string, quote: string, cap: number) {
    if (!value || value.length > (key === "skills" ? 120 : 280) || quote.length > 350 ||
      /\[(?:NAME|EMAIL|PHONE|URL|PROFILE LINK|ADDRESS|IDENTIFIER|PERSONAL DETAILS)\]/.test(value + quote) ||
      output[key].length >= cap || output[key].some(item => item.value.toLowerCase() === value.toLowerCase())) return;
    output[key].push({ value, quote });
  }
  for (const match of source.matchAll(vocabulary)) add("skills", match[0], match[0], 30);
  let section: "education" | "experience" | "skills" | null = null;
  for (const raw of source.split(/\n|(?=\b(?:TECHNICAL SKILLS|EDUCATION|PROFESSIONAL EXPERIENCE|WORK EXPERIENCE|SELECTED PROJECTS|PROJECTS|PROFESSIONAL SUMMARY)\b)/)) {
    const line = raw.trim();
    if (!line || /^[-_─—–=•*\s]{3,}$/.test(line)) continue;
    const heading = line.match(/^(technical skills|skills|education|work experience|professional experience|employment|experience|projects|selected projects|certifications|professional summary|summary|objective|awards|activities)\s*(?::\s*(.*))?$/i) ?? line.match(/^(TECHNICAL SKILLS|EDUCATION|PROFESSIONAL EXPERIENCE|WORK EXPERIENCE|SELECTED PROJECTS|PROJECTS|PROFESSIONAL SUMMARY)\s+(.+)$/);
    let content = line;
    if (heading) {
      const name = heading[1].toLowerCase();
      section = name.includes("skills") ? "skills" : name === "education" ? "education" :
        /experience|employment|projects/.test(name) ? "experience" : null;
      content = heading[2] ?? "";
    } else if (/^[A-Z][A-Z\s/&-]{3,}$/.test(line) && section !== "education") { section = null; continue; }
    if (!content) continue;
    if (section === "education" || /\b(?:Bachelor(?:'s)?|Master(?:'s)?|Associate(?:'s)?|BS|BA|MS|PhD)\b|\b(?:B\.S\.|B\.A\.|M\.S\.)|\b(?:university|college|institute of technology)\b/i.test(content)) {
      add("education", content.slice(0, 280), content.slice(0, 280), 5);
    } else if (section === "experience" || /^(?:[•*–-]\s*)?(?:built|developed|implemented|designed|created|deployed|managed|maintained|tested|led|supported|automated)\b/i.test(content)) {
      add("experience", content.slice(0, 280), content.slice(0, 280), 5);
    }
  }
  return output.skills.length || output.education.length || output.experience.length
    ? validateResumeExtraction(output, source) : null;
}
