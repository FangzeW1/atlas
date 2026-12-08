import { inferEmployment, inferWorkplace } from "./classification";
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

function plainText(html: string | null): string | null {
  if (!html) return null;
  const text = html.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "").replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, "")
    .replace(/<\/?(?:p|div|li|br|h[1-6])\b[^>]*>/gi, "\n").replace(/<[^>]*>/g, "")
    .replace(/&nbsp;|&#160;/g, " ").replace(/&amp;/g, "&").trim();
  return text || null;
}

export async function retrieveGreenhouseOpportunities(employer: Employer): Promise<BoardResult> {
  try {
    const response = await fetch(`https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(employer.boardId)}/jobs?content=true`, {
      cache: "no-store", redirect: "error", signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) return { ok: false, error: `Greenhouse returned HTTP ${response.status}.` };
    const payload: unknown = await response.json();
    if (!record(payload) || !Array.isArray(payload.jobs)) return { ok: false, error: "Greenhouse returned an invalid jobs response." };
    const opportunities: Opportunity[] = [];
    for (const job of payload.jobs) {
      if (!record(job) || typeof job.id !== "number" || !Number.isSafeInteger(job.id) || !string(job.title)) {
        return { ok: false, error: "A Greenhouse posting is missing its ID or title." };
      }
      const description = plainText(string(job.content));
      const sourceUrl = string(job.absolute_url);
      opportunities.push({
        sourceProvider: employer.provider, boardId: employer.boardId, sourceId: String(job.id),
        companyName: employer.name, title: string(job.title)!,
        location: record(job.location) ? string(job.location.name) : null,
        additionalLocations: null, country: null,
        employmentType: inferEmployment(string(job.title)!, description),
        workplaceType: inferWorkplace(string(job.title)!, record(job.location) ? string(job.location.name) : null, description),
        listingCreatedAt: null, description, deadlineEvidence: detectApplicationDeadline(description),
        sourceUrl, applicationUrl: sourceUrl,
      });
    }
    return { ok: true, opportunities };
  } catch {
    return { ok: false, error: "Unable to retrieve the Greenhouse job board." };
  }
}
