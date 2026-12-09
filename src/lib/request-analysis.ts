import type { Opportunity, OpportunityAnalysisResponse } from "./types";

const messages = {
  request_too_large: "Your profile is too large to send. Shorten it and try again.",
  invalid_json: "The analysis request couldn’t be read. Try again.",
  invalid_request: "The listing or profile details weren’t accepted. Check your profile and refresh the results.",
  employer_not_found: "This employer is no longer available for analysis. Refresh the results.",
  analysis_unavailable: "AI analysis is currently unavailable. You can still explore listings and check application pages.",
  analysis_busy: "AI analysis is busy.",
  rate_limited: "The analysis request limit has been reached.",
  listing_retrieval_failed: "The employer board couldn’t be reached. Try analyzing this listing again.",
  opportunity_not_found: "The listing could not be found on the employer board. Refresh the results.",
  listing_description_unavailable: "This listing has no description available for analysis.",
  analysis_timed_out: "AI analysis timed out. Try again.",
  analysis_provider_error: "The AI service couldn’t complete the analysis. Try again.",
  invalid_analysis_response: "The AI response didn’t pass ATLAS’s evidence checks. Try again.",
} as const;


function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isText(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

// Do not display a partial or stale response from an earlier API contract.
// The server remains authoritative for validating source evidence.
function isAnalysisResponse(value: unknown): value is OpportunityAnalysisResponse {
  if (!isObject(value) || !isObject(value.opportunity) || !isObject(value.analysis) ||
      !isObject(value.deadlineEvidence) || !isObject(value.availabilityVerification)) {
    return false;
  }
  const { opportunity, analysis, deadlineEvidence, availabilityVerification } = value;
  if ((opportunity.sourceProvider !== "lever" && opportunity.sourceProvider !== "greenhouse" && opportunity.sourceProvider !== "ashby") ||
      !isText(opportunity.employer) || !isText(opportunity.sourceId) || !isText(opportunity.title) ||
      !isText(analysis.careerAlignmentExplanation) ||
      !Array.isArray(analysis.qualificationAssessments) ||
      !Array.isArray(analysis.otherDemonstratedStrengths) ||
      !Array.isArray(analysis.importantUncertainties) ||
      !Array.isArray(analysis.supportingExcerpts) ||
      !analysis.importantUncertainties.every(isText) ||
      !analysis.supportingExcerpts.every(isText)) {
    return false;
  }
  const excerpts = new Set<string>();
  for (const item of analysis.qualificationAssessments) {
    if (!isObject(item) || !isText(item.requirement) || !isText(item.jobExcerpt) ||
        !isText(item.explanation) ||
        !["required", "preferred", "unspecified"].includes(String(item.classification)) ||
        !["supported", "partial", "unknown", "potential-mismatch"].includes(String(item.status)) ||
        (item.profileExcerpt !== null && !isText(item.profileExcerpt)) ||
        ((item.status === "unknown") !== (item.profileExcerpt === null)) ||
        excerpts.has(item.jobExcerpt)) {
      return false;
    }
    excerpts.add(item.jobExcerpt);
  }
  for (const item of analysis.otherDemonstratedStrengths) {
    if (!isObject(item) || !isText(item.item) || !isText(item.jobExcerpt) ||
        !isText(item.profileExcerpt) || excerpts.has(item.jobExcerpt)) {
      return false;
    }
    excerpts.add(item.jobExcerpt);
  }
  if (!["explicit", "priority", "conditional", "rolling", "open-until-filled", "not-detected"].includes(String(deadlineEvidence.status)) ||
      (deadlineEvidence.status === "not-detected"
        ? deadlineEvidence.supportingText !== null
        : !isText(deadlineEvidence.supportingText)) ||
      !["reachable", "unavailable", "inconclusive"].includes(String(availabilityVerification.status)) ||
      !isText(availabilityVerification.checkedAt) ||
      !Number.isFinite(Date.parse(availabilityVerification.checkedAt))) {
    return false;
  }
  return availabilityVerification.httpStatus === undefined ||
    (Number.isInteger(availabilityVerification.httpStatus) &&
      Number(availabilityVerification.httpStatus) >= 100 &&
      Number(availabilityVerification.httpStatus) <= 599);
}

export type AnalysisOutcome =
  | { status: "success"; result: OpportunityAnalysisResponse }
  | { status: "error"; message: string; retryAfter?: number };

export async function requestAnalysis(
  opportunity: Pick<Opportunity, "sourceProvider" | "companyName" | "sourceId">,
  body: string,
): Promise<AnalysisOutcome> {
  try {
    const response = await fetch("/api/opportunities/analyze", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body,
      signal: AbortSignal.timeout(65_000),
    });
    if (!response.ok) {
      const payload = await response.json().catch(() => null);
      const code: unknown = payload?.error;
      const message = typeof code === "string" && Object.hasOwn(messages, code)
        ? messages[code as keyof typeof messages]
        : "Analysis couldn’t be completed. Try again.";
      const delay = Number(response.headers.get("Retry-After"));
      return {
        status: "error",
        message,
        ...(response.status === 429 && { retryAfter: delay > 0 && delay <= 60 ? delay : 60 }),
      };
    }

    const result: unknown = await response.json();
    if (!isAnalysisResponse(result)) {
      return { status: "error", message: "The analysis response had an unexpected format. Try again." };
    }
    if (
      result.opportunity.sourceProvider !== opportunity.sourceProvider ||
      result.opportunity.employer !== opportunity.companyName ||
      result.opportunity.sourceId !== opportunity.sourceId
    ) {
      return { status: "error", message: "The analysis didn’t match this listing. Try again." };
    }
    return { status: "success", result };
  } catch (error) {
    return {
      status: "error",
      message: error instanceof Error && error.name === "TimeoutError"
        ? "The analysis request timed out. Try again."
        : "Analysis couldn’t be loaded. Try again.",
    };
  }
}
