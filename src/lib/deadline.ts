import type { DeadlineEvidence } from "./types";

const EXPLICIT_DEADLINE_PHRASE =
  /\b(?:application deadline|applications?\s+(?:close|closing|due)|apply\s+by|please\s+apply\s+by|applications?\s+accepted\s+until|applications?\s+(?:must\s+be\s+submitted|must\s+be\s+received)\s+(?:by|no\s+later\s+than)|application\s+closing\s+date)\b/i;
const EXPLICIT_DATE =
  /\b(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+\d{1,2}(?:st|nd|rd|th)?(?:,?\s+\d{4})?\b|\b\d{1,2}(?:\/|-)\d{1,2}(?:\/|-)\d{2,4}\b|\b\d{4}-\d{2}-\d{2}\b/i;

export function detectApplicationDeadline(
  description: string | null,
): DeadlineEvidence {
  if (!description) {
    return { status: "not-detected", supportingText: null };
  }

  const statements = description.replace(/(application deadline|application closing date)\s*:?\s*\n\s*/gi, "$1: ").match(/[^.!?\n]*(?:[.!?]|\n|$)/g) ?? [];
  for (const statement of statements) {
    if (
      EXPLICIT_DEADLINE_PHRASE.test(statement) &&
      EXPLICIT_DATE.test(statement)
    ) {
      return {
        status: "explicit",
        supportingText: statement.trim(),
      };
    }
  }

  for (const statement of statements) {
    if (/\b(?:applications?[^.!?\n]{0,100}(?:on an ongoing basis|on a rolling basis|until (?:the position is )?filled)|(?:position|posting|applications?)\s+(?:will remain |remain[s]? )?open until filled)\b/i.test(statement)) {
      return { status: "rolling", supportingText: statement.trim() };
    }
  }
  return { status: "not-detected", supportingText: null };
}

export function deadlineDate(evidence: DeadlineEvidence): string | null {
  if (evidence.status !== "explicit") return null;
  const match = evidence.supportingText.match(/\b(\d{4})-(\d{2})-(\d{2})\b|\b(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})\b/i);
  if (!match) return null;
  const year = Number(match[1] ?? match[6]);
  const month = match[2] ? Number(match[2]) : ["jan","feb","mar","apr","may","jun","jul","aug","sep","oct","nov","dec"].indexOf(match[4].slice(0,3).toLowerCase()) + 1;
  const day = Number(match[3] ?? match[5]);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return date.toISOString().slice(0, 10);
}

export function compareDeadlines(a: DeadlineEvidence, b: DeadlineEvidence, today: string): number {
  const rank = (e: DeadlineEvidence) => {
    const date = deadlineDate(e);
    return date ? (date < today ? 4 : 0) : e.status === "explicit" ? 1 : e.status === "rolling" ? 2 : 3;
  };
  return rank(a) - rank(b) || (deadlineDate(a) ?? "").localeCompare(deadlineDate(b) ?? "");
}

