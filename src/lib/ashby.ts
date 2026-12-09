import { normalizeEmployment, normalizeWorkplace } from "./classification";
import type { Employer } from "./companies";
import type { BoardResult } from "./providers";
import type { Opportunity } from "./types";
import { detectApplicationDeadline } from "./deadline";

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function string(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

export async function retrieveAshbyOpportunities(employer: Employer): Promise<BoardResult> {
  try {
    const response = await fetch(`https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(employer.boardId)}`, {
      cache: "no-store", redirect: "error", signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) return { ok: false, error: `Ashby returned HTTP ${response.status}.` };
    const payload: unknown = await response.json();
    if (!record(payload) || !Array.isArray(payload.jobs)) return { ok: false, error: "Ashby returned an invalid jobs response." };
    const opportunities: Opportunity[] = [];
    for (const job of payload.jobs) {
      if (!record(job) || job.isListed !== true) continue;
      const title = string(job.title);
      const sourceUrl = string(job.jobUrl);
      if (!title || !sourceUrl) return { ok: false, error: "An Ashby posting is missing its title or URL." };
      const url = new URL(sourceUrl);
      const sourceId = url.pathname.split("/").filter(Boolean).at(-1);
      if (url.protocol !== "https:" || url.hostname !== "jobs.ashbyhq.com" || !sourceId) return { ok: false, error: "Invalid Ashby posting URL." };
      const description = string(job.descriptionPlain);
      const address = record(job.address) && record(job.address.postalAddress) ? job.address.postalAddress : null;
      const additionalLocations = Array.isArray(job.secondaryLocations) ? job.secondaryLocations.flatMap(item => record(item) && string(item.location) ? [string(item.location)!] : []) : [];
      opportunities.push({
        sourceProvider: employer.provider, boardId: employer.boardId, sourceId,
        companyName: employer.name, title, location: string(job.location),
        additionalLocations: additionalLocations.length ? additionalLocations : null,
        country: address ? string(address.addressCountry) : null,
        employmentType: normalizeEmployment(string(job.employmentType)),
        workplaceType: normalizeWorkplace(string(job.workplaceType)),
        listingCreatedAt: string(job.publishedAt), description,
        deadlineEvidence: detectApplicationDeadline(description),
        sourceUrl, applicationUrl: string(job.applyUrl),
      });
    }
    return { ok: true, opportunities };
  } catch {
    return { ok: false, error: "Unable to retrieve the Ashby job board." };
  }
}
