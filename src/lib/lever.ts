import { classifyEmployment, classifyWorkplace } from "./classification";
import type { Employer } from "./companies";
import { detectApplicationDeadline } from "./deadline";
import type { Opportunity } from "./types";

const LEVER_API_BASE_URL = "https://api.lever.co/v0/postings";
const REQUEST_TIMEOUT_MS = 15_000;

type LeverRetrievalResult =
  | { ok: true; opportunities: Opportunity[] }
  | { ok: false; error: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function optionalString(value: unknown): string | null {
  if (typeof value !== "string") {
    return null;
  }

  const trimmedValue = value.trim();
  return trimmedValue.length > 0 ? trimmedValue : null;
}

function toIsoTimestamp(value: unknown): string | null {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return null;
  }

  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function normalizePosting(
  posting: Record<string, unknown>,
  employer: Employer,
): Opportunity | null {
  const sourceId = optionalString(posting.id);
  const title = optionalString(posting.text);

  if (!sourceId || !title) {
    return null;
  }

  const categories = isRecord(posting.categories) ? posting.categories : null;
  const location = optionalString(categories?.location);
  const allLocations = categories?.allLocations;
  const additionalLocations =
    location !== null && Array.isArray(allLocations)
      ? allLocations
          .map(optionalString)
          .filter((value): value is string => value !== null && value !== location)
      : null;

  const classificationDescription = [posting.descriptionPlain, posting.openingPlain, posting.additionalPlain].map(optionalString).filter(Boolean).join("\n");
  const employmentEvidence = classifyEmployment(optionalString(categories?.commitment), title, classificationDescription);
  const workplaceEvidence = classifyWorkplace(optionalString(posting.workplaceType), title, location, classificationDescription);
  return {
    sourceProvider: employer.provider,
    boardId: employer.boardId,
    sourceId,
    companyName: employer.name,
    title,
    location,
    additionalLocations,
    country:
      optionalString(posting.country) ?? optionalString(categories?.country),
    employmentType: employmentEvidence.value,
    employmentEvidence,
    workplaceType: workplaceEvidence.value,
    workplaceEvidence,
    listingCreatedAt: toIsoTimestamp(posting.createdAt),
    description: optionalString(posting.descriptionPlain),
    deadlineEvidence: detectApplicationDeadline(
      [optionalString(posting.descriptionPlain), optionalString(posting.additionalPlain), optionalString(posting.openingPlain)].filter(Boolean).join("\n"),
    ),
    sourceUrl: optionalString(posting.hostedUrl),
    applicationUrl: optionalString(posting.applyUrl),
  };
}

export async function retrieveLeverOpportunities(
  employer: Employer,
): Promise<LeverRetrievalResult> {
  const url = `${LEVER_API_BASE_URL}/${encodeURIComponent(employer.boardId)}?mode=json`;

  let response: Response;
  try {
    response = await fetch(url, {
      cache: "no-store",
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (error) {
    if (error instanceof Error && error.name === "TimeoutError") {
      return { ok: false, error: "Request timed out after 15 seconds." };
    }

    return { ok: false, error: "Unable to reach the Lever job board." };
  }

  if (!response.ok) {
    return {
      ok: false,
      error: `Lever returned HTTP ${response.status}.`,
    };
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    return { ok: false, error: "Lever returned invalid JSON." };
  }

  if (!Array.isArray(payload)) {
    return { ok: false, error: "Lever returned an invalid postings response." };
  }

  const opportunities: Opportunity[] = [];
  for (const item of payload) {
    if (!isRecord(item)) {
      return { ok: false, error: "Lever returned an invalid posting." };
    }

    const opportunity = normalizePosting(item, employer);
    if (!opportunity) {
      return {
        ok: false,
        error: "A Lever posting is missing its ID or title.",
      };
    }

    opportunities.push(opportunity);
  }

  return { ok: true, opportunities };
}
