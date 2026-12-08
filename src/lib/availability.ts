import type { AvailabilityVerification, Opportunity } from "./types";

const VERIFICATION_TIMEOUT_MS = 10_000;
const TRUSTED_LEVER_HOSTS = new Set(["jobs.lever.co", "apply.lever.co"]);

function isTrustedApplicationUrl(
  value: string | null,
  sourceId: string,
  provider: Opportunity["sourceProvider"],
): value is string {
  if (!value) {
    return false;
  }

  try {
    const url = new URL(value);
    return (
      url.protocol === "https:" &&
      (provider === "lever" ? TRUSTED_LEVER_HOSTS.has(url.hostname) : ["boards.greenhouse.io", "job-boards.greenhouse.io"].includes(url.hostname)) &&
      url.username === "" &&
      url.password === "" &&
      url.port === "" &&
      (provider === "lever" ? url.pathname.split("/").includes(sourceId) : /^\d+$/.test(sourceId) && url.pathname.endsWith(`/jobs/${sourceId}`))
    );
  } catch {
    return false;
  }
}

export async function verifyOpportunityAvailability(
  opportunity: Opportunity,
): Promise<AvailabilityVerification> {
  if (
    !isTrustedApplicationUrl(opportunity.applicationUrl, opportunity.sourceId, opportunity.sourceProvider)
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
