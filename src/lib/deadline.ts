import type { DeadlineEvidence } from "./types";

const monthNames = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const dateRegex = /\b(?:20\d{2}-\d{2}-\d{2}|\d{1,2}[/-]\d{1,2}[/-]\d{4}|(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+\d{1,2}(?:st|nd|rd|th)?(?:,?\s+20\d{2})?|\d{1,2}(?:st|nd|rd|th)?\s+(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)(?:\s+20\d{2})?)\b/gi;
const applicationRegex = /\b(?:application(?:s)?\s+(?:deadline|closing\s+date|close(?:s|d|ing)?|due\s+date|due|must\s+be\s+(?:submitted|received)\s+(?:by|no\s+later\s+than)|accepted\s+(?:through|until))|apply\s+(?:by|before|no\s+later\s+than)|deadline\s+to\s+apply|last\s+day\s+to\s+apply|submission\s+deadline|closing\s+date\s+for\s+applications|applications?\s+will\s+close|applications?\s+are\s+due)\b/gi;
const priorityRegex = /\b(?:priority\s+(?:application|consideration|review|submission)\s+(?:deadline|date)|(?:priority|first)\s+consideration\s+(?:by|until)|(?:apply|applications?\s+(?:received|submitted))\s+by.{0,60}\b(?:priority|first\s+consideration))\b/i;
const conditionalRegex = /\b(?:may\s+close\s+(?:early|earlier)|clos(?:e|ing)\s+(?:early|earlier)|subject\s+to\s+early\s+closure|or\s+until\s+filled|whichever\s+(?:comes|occurs)\s+first|may\s+change\s+based\s+on\s+(?:business|hiring)\s+needs)\b/i;
const filledRegex = /\b(?:(?:position|posting|role|applications?|vacancy)\s+(?:(?:will\s+)?remain\s+)?open\s+until\s+filled|applications?\s+(?:accepted|reviewed)\s+until\s+(?:the\s+)?(?:position|role)\s+is\s+filled)\b/i;
const rollingRegex = /\b(?:rolling\s+(?:applications?|admissions?|recruitment|basis)|applications?\s+(?:are\s+)?(?:accepted|reviewed|considered)\s+(?:on\s+)?(?:an?\s+)?(?:ongoing|rolling)\s+basis|applications?\s+(?:accepted|reviewed|considered)\s+continuously|applications?[^.!?\n]{0,100}\s+on\s+(?:an?\s+)?(?:ongoing|rolling)\s+basis)\b/i;

function validDate(year: number, month: number, day: number): string | null {
  if (year < 2000 || year > 2099 || month < 1 || month > 12 || day < 1 || day > 31) return null;
  const d = new Date(Date.UTC(year, month - 1, day));
  return d.getUTCFullYear() === year && d.getUTCMonth() === month - 1 && d.getUTCDate() === day
    ? d.toISOString().slice(0, 10) : null;
}

function parseDate(raw: string): string | null {
  const value = raw.replace(/(\d)(?:st|nd|rd|th)\b/gi, "$1");
  let m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (m) return validDate(+m[1], +m[2], +m[3]);
  m = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(value);
  if (m) return validDate(+m[3], +m[1], +m[2]); // US numeric format, no year guessing.
  m = /^([A-Za-z]+)\s+(\d{1,2}),?\s+(\d{4})$/.exec(value);
  if (m) return validDate(+m[3], monthNames.indexOf(m[1].slice(0, 3).toLowerCase()) + 1, +m[2]);
  m = /^(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})$/.exec(value);
  if (m) return validDate(+m[3], monthNames.indexOf(m[2].slice(0, 3).toLowerCase()) + 1, +m[1]);
  return null;
}

function candidates(statement: string) {
  return [...statement.matchAll(dateRegex)].map(m => ({ text: m[0], index: m.index, date: parseDate(m[0]) }));
}

function matchingDates(statement: string) {
  const anchors = [...statement.matchAll(applicationRegex)];
  return candidates(statement).filter(candidate =>
    anchors.some(anchor => {
      const between = statement.slice(anchor.index + anchor[0].length, candidate.index);
      return candidate.index >= anchor.index && between.length <= 85 &&
        !/\b(?:start(?:s|ing)?|begin(?:s|ning)?|posted|published|interview|orientation|graduation)\b/i.test(between);
    }) ||
    /\b(?:application|submission|priority)\s+deadline\b/i.test(statement.slice(candidate.index + candidate.text.length, candidate.index + candidate.text.length + 42))
  );
}

export function detectApplicationDeadline(description: string | null): DeadlineEvidence {
  if (!description) return { status: "not-detected", supportingText: null };
  const normalized = description.replace(/\r/g, "\n")
    .replace(/\b(application deadline|application closing date|priority consideration deadline|closing date)\s*:\s*\n\s*/gi, "$1: ");
  const statements = normalized.split(/(?<=[.!?])\s+|[\n;]+/).map(s => s.trim()).filter(Boolean);
  let yearless: DeadlineEvidence | null = null;
  for (const statement of statements) {
    const matches = matchingDates(statement);
    if (!matches.length) continue;
    const status = priorityRegex.test(statement) ? "priority" : conditionalRegex.test(statement) ? "conditional" : "explicit";
    if (matches.some(m => m.date)) return { status, supportingText: statement };
    if (matches.some(m => !/\d{4}/.test(m.text))) yearless ??= { status, supportingText: statement };
  }
  if (yearless) return yearless;
  for (const statement of statements) {
    if (filledRegex.test(statement)) return { status: "open-until-filled", supportingText: statement };
    if (rollingRegex.test(statement)) return { status: "rolling", supportingText: statement };
  }
  return { status: "not-detected", supportingText: null };
}

export function deadlineDate(evidence: DeadlineEvidence): string | null {
  if (evidence.status !== "explicit" && evidence.status !== "priority" && evidence.status !== "conditional") return null;
  // Greenhouse publishes an exact UTC closing instant, not a local calendar date.
  // Use its UTC date for ordering while preserving the original timestamp in the evidence.
  const official = /^Greenhouse application_deadline \(UTC\): (20\d{2}-\d{2}-\d{2})T/.exec(evidence.supportingText);
  if (official) return official[1];
  return matchingDates(evidence.supportingText).find(m => m.date)?.date ?? null;
}

export function matchesDeadlineFilter(evidence: DeadlineEvidence, filter: string, today: string): boolean {
  const date = deadlineDate(evidence);
  const soon = date && date >= today &&
    (Date.parse(date + "T00:00:00Z") - Date.parse(today + "T00:00:00Z")) <= 14 * 86400000;
  switch (filter) {
    case "confirmed": return evidence.status === "explicit" && !!date && date >= today;
    case "closing-soon": return evidence.status === "explicit" && !!soon;
    case "rolling": return evidence.status === "rolling" || evidence.status === "open-until-filled";
    case "unknown": return evidence.status === "not-detected";
    case "priority": return evidence.status === "priority";
    case "conditional": return evidence.status === "conditional";
    default: return true;
  }
}

export function compareDeadlines(a: DeadlineEvidence, b: DeadlineEvidence, today: string): number {
  const rank = (e: DeadlineEvidence) => {
    const date = deadlineDate(e);
    if (date && date < today) return 6;
    if (date && e.status === "explicit") return 0;
    if (date && e.status === "priority") return 1;
    if (date && e.status === "conditional") return 2;
    if (e.status === "explicit" || e.status === "priority" || e.status === "conditional") return 3;
    if (e.status === "rolling" || e.status === "open-until-filled") return 4;
    return 5;
  };
  return rank(a) - rank(b) || (deadlineDate(a) ?? "").localeCompare(deadlineDate(b) ?? "");
}
