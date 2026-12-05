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

    const result: OpportunityAnalysisResponse = await response.json();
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
