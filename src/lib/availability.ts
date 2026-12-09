import type { AvailabilityVerification, Opportunity } from "./types";

const VERIFICATION_TIMEOUT_MS = 10_000;
const TRUSTED_LEVER_HOSTS = new Set(["jobs.lever.co", "apply.lever.co"]);
const ASHBY_HOST = "jobs.ashbyhq.com";

function isTrustedApplicationUrl(
  value: string | null,
  sourceId: string,
  provider: Opportunity["sourceProvider"],
  boardId: string,
): value is string {
  if (!value) {
    return false;
  }

  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password || url.port) return false;
    const segments = url.pathname.split("/").filter(Boolean);
    if (provider === "lever") {
      return TRUSTED_LEVER_HOSTS.has(url.hostname) && segments.includes(sourceId);
    }
    if (provider === "greenhouse") {
      return ["boards.greenhouse.io", "job-boards.greenhouse.io"].includes(url.hostname) &&
        /^\\d+$/.test(sourceId) && url.pathname.endsWith(`/jobs/${sourceId}`);
    }
    if (provider === "ashby") {
      // Ashby application links can use /<board>/<job-id>/application or /apply.
      // Require the exact listing ID and the official board host before fetching.
      return url.hostname === ASHBY_HOST && segments.length >= 2 &&
        segments[0] === boardId && segments[1] === sourceId &&
        (segments.length === 2 || (segments.length === 3 &&
          ["application", "apply"].includes(segments[2])));
    }
    return false;
  } catch {
    return false;
  }
}

export async function verifyOpportunityAvailability(
  opportunity: Opportunity,
): Promise<AvailabilityVerification> {
  if (
    !isTrustedApplicationUrl(opportunity.applicationUrl, opportunity.sourceId, opportunity.sourceProvider, opportunity.boardId)
  ) {
    return { status: "inconclusive", checkedAt: new Date().toISOString() };
  }

  try {
    const response = await fetch(opportunity.applicationUrl, {
      method: "HEAD",
      cache: "no-store",
      redirect: "manual",
      signal: AbortSignal.timeout(VERIFICATION_TIMEOUT_MS),
    });

    const checkedAt = new Date().toISOString();
    if (response.status === 404 || response.status === 410) {
      return { status: "unavailable", checkedAt, httpStatus: response.status };
    }

    if (response.ok) {
      return { status: "reachable", checkedAt, httpStatus: response.status };
    }

    return { status: "inconclusive", checkedAt, httpStatus: response.status };
  } catch {
    return { status: "inconclusive", checkedAt: new Date().toISOString() };
  }
}
