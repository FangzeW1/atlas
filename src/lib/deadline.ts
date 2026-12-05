import type { DeadlineEvidence } from "./types";

const EXPLICIT_DEADLINE_PHRASE =
  /\b(?:application deadline|applications?\s+(?:close|closing|due)|apply\s+by|please\s+apply\s+by|applications?\s+accepted\s+until)\b/i;
const EXPLICIT_DATE =
  /\b(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+\d{1,2}(?:st|nd|rd|th)?(?:,?\s+\d{4})?\b|\b\d{1,2}(?:\/|-)\d{1,2}(?:\/|-)\d{2,4}\b|\b\d{4}-\d{2}-\d{2}\b/i;

export function detectApplicationDeadline(
  description: string | null,
): DeadlineEvidence {
  if (!description) {
    return { status: "not-detected", supportingText: null };
  }

  const statements = description.match(/[^.!?\n]*(?:[.!?]|\n|$)/g) ?? [];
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

  return { status: "not-detected", supportingText: null };
}
