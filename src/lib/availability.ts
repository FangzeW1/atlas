import type { AvailabilityVerification, Opportunity } from "./types";

const VERIFICATION_TIMEOUT_MS = 10_000;
const TRUSTED_LEVER_HOSTS = new Set(["jobs.lever.co", "apply.lever.co"]);

function isTrustedApplicationUrl(
  value: string | null,
  sourceId: string,
): value is string {
  if (!value) {
    return false;
  }

  try {
    const url = new URL(value);
    return (
      url.protocol === "https:" &&
      TRUSTED_LEVER_HOSTS.has(url.hostname) &&
      url.username === "" &&
      url.password === "" &&
      url.port === "" &&
      url.pathname.split("/").includes(sourceId)
    );
  } catch {
    return false;
  }
}

export async function verifyOpportunityAvailability(
  opportunity: Opportunity,
): Promise<AvailabilityVerification> {
  if (
    opportunity.sourceProvider !== "lever" ||
    !isTrustedApplicationUrl(opportunity.applicationUrl, opportunity.sourceId)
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
