import { acquireAnalysisPermit } from "@/lib/analysis-limits";
import { EMPLOYERS } from "@/lib/companies";
import { verifyOpportunityAvailability } from "@/lib/availability";
import {
  analyzeOpportunity,
  hasGroqConfiguration,
  parseAnalysisRequest,
} from "@/lib/opportunity-analysis";
import { retrieveProviderOpportunities } from "@/lib/providers";

import { analysisRequestLimits } from "@/lib/career-profile";
import type { OpportunityAnalysisResponse } from "@/lib/types";

function errorResponse(error: string, status: number, retryAfter?: number) {
  const headers = new Headers();
  if (retryAfter !== undefined) {
    headers.set("Retry-After", String(retryAfter));
  }
  return Response.json({ error }, { status, headers });
}

export async function POST(request: Request) {
  const contentLength = Number(request.headers.get("content-length"));
  if (Number.isFinite(contentLength) && contentLength > analysisRequestLimits.requestSize) {
    return errorResponse("request_too_large", 413);
  }

  let body: unknown;
  try {
    const text = await request.text();
    if (text.length > analysisRequestLimits.requestSize) {
      return errorResponse("request_too_large", 413);
    }
    body = JSON.parse(text);
  } catch {
    return errorResponse("invalid_json", 400);
  }

  const input = parseAnalysisRequest(body);
  if (!input) {
    return errorResponse("invalid_request", 400);
  }

  const employer = EMPLOYERS.find(
    (registeredEmployer) =>
      registeredEmployer.name.toLowerCase() === input.employer.toLowerCase(),
  );
  if (!employer || employer.provider !== input.sourceProvider) {
    return errorResponse("employer_not_found", 404);
  }

  if (!hasGroqConfiguration()) {
    return errorResponse("analysis_unavailable", 503);
  }

  const permit = acquireAnalysisPermit();
  if (!permit.ok) {
    return errorResponse(
      permit.reason === "busy" ? "analysis_busy" : "rate_limited",
      429,
      permit.reason === "busy" ? 15 : 60,
    );
  }

  try {
    const retrieval = await retrieveProviderOpportunities(employer);
    if (!retrieval.ok) {
      return errorResponse("listing_retrieval_failed", 502);
    }

    const opportunity = retrieval.opportunities.find(
      (item) => item.sourceId === input.sourceId,
    );
    if (!opportunity) {
      return errorResponse("opportunity_not_found", 404);
    }
    if (!opportunity.description) {
      return errorResponse("listing_description_unavailable", 422);
    }

    const result = await analyzeOpportunity(opportunity, input.profile);
    if (!result.ok) {
      if (result.reason === "missing-configuration") {
        return errorResponse("analysis_unavailable", 503);
      }
      if (result.reason === "timeout") {
        return errorResponse("analysis_timed_out", 504);
      }
      return errorResponse(
        result.reason === "api-error"
          ? "analysis_provider_error"
          : "invalid_analysis_response",
        502,
      );
    }

    const availabilityVerification =
      await verifyOpportunityAvailability(opportunity);

    return Response.json({
      opportunity: {
        sourceProvider: opportunity.sourceProvider,
        employer: opportunity.companyName,
        sourceId: opportunity.sourceId,
        title: opportunity.title,
      },
      deadlineEvidence: opportunity.deadlineEvidence,
      availabilityVerification,
      analysis: result.analysis,
    } satisfies OpportunityAnalysisResponse);
  } finally {
    permit.release();
  }
}
