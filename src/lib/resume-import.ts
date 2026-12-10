import { inflateRawSync, inflateSync } from "node:zlib";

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
function decodePdfLiteral(raw: string) {
  return raw.replace(/\\([0-7]{1,3}|[nrtbf()\\])/g, (_m, escape: string) => {
    const named: Record<string, string> = { n: "\n", r: "\r", t: "\t", b: "", f: "", "(": "(", ")": ")", "\\": "\\" };
    return /^[0-7]/.test(escape) ? String.fromCharCode(parseInt(escape, 8)) : named[escape] ?? escape;
  }).replace(/\\\r?\n/g, "");
}
function textFromPdfStream(data: Buffer) {
  const contents = data.toString("latin1");
  const parts: string[] = [];
  for (const block of contents.matchAll(/\bBT\b([\s\S]*?)\bET\b/g)) {
    const commands = block[1].matchAll(/(\((?:\\[\s\S]|[^\\)])*\)|<[0-9a-fA-F\s]+>)\s*Tj\b|\[([\s\S]*?)\]\s*TJ\b/g);
    for (const cmd of commands) {
      const raw = cmd[1] ?? cmd[2];
      const strings = [...raw.matchAll(/\((?:\\[\s\S]|[^\\)])*\)|<[0-9a-fA-F\s]+>/g)];
      const value = strings.map((token) => {
        const item = token[0];
        if (item[0] === "(") return decodePdfLiteral(item.slice(1, -1));
        const hex = item.slice(1, -1).replace(/\s/g, "");
        if (hex.length < 2 || hex.length % 2) return "";
        const bytes = Buffer.from(hex, "hex");
        return bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff
          ? [...Array(Math.floor((bytes.length - 2) / 2))].map((_, i) => String.fromCharCode(bytes.readUInt16BE(i * 2 + 2))).join("")
          : bytes.toString("latin1");
      }).join("");
      if (value.trim()) parts.push(value);
    }
  }
  return parts.join("\n");
}
export function extractPdf(buffer: Buffer) {
  if (!buffer.subarray(0, 8).toString("latin1").startsWith("%PDF-")) throw new Error("invalid_file");
  const raw = buffer.toString("latin1");
  if (/\/Encrypt\b/.test(raw)) throw new Error("encrypted_pdf");
  const parts: string[] = [];
  let total = 0;
  for (const match of raw.matchAll(/<<([\s\S]*?)>>\s*stream\r?\n([\s\S]*?)\r?\nendstream/g)) {
    const dictionary = match[1];
    if (/\/Filter\b/.test(dictionary) && !/\/FlateDecode\b/.test(dictionary)) continue;
    if (/\/Filter\s*\[/.test(dictionary) && (dictionary.match(/\/[A-Za-z]+Decode\b/g) ?? []).length !== 1) continue;
    const bytes = Buffer.from(match[2], "latin1");
    let decoded: Buffer;
    try {
      decoded = /\/FlateDecode\b/.test(dictionary)
        ? inflateSync(bytes, { maxOutputLength: resumeLimits.extractedBytes })
        : bytes;
    } catch { continue; }
    total += decoded.length;
    if (total > resumeLimits.extractedBytes) throw new Error("file_too_complex");
    parts.push(textFromPdfStream(decoded));
  }
  return parts.filter(Boolean).join("\n");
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
