import { classifyEmployment, classifyWorkplace, normalizeEmployment, normalizeWorkplace } from "./classification";
import type { Employer } from "./companies";
import type { BoardResult } from "./providers";
import type { Opportunity } from "./types";
import { deadlineDate, detectApplicationDeadline } from "./deadline";

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function string(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function metadataClassification(metadata: unknown, names: string[], normalize: (value: string | null) => string | null): string | null {
  if (!Array.isArray(metadata)) return null;
  const values = new Set<string>();
  for (const field of metadata) {
    if (!record(field) || !names.includes(string(field.name)?.toLowerCase() ?? "")) continue;
    for (const raw of Array.isArray(field.value) ? field.value : [field.value]) {
      const value = normalize(string(raw));
      if (value) values.add(value);
    }
  }
  return values.size === 1 ? [...values][0] : null;
}

function plainText(html: string | null): string | null {
  if (!html) return null;
  const text = html.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "").replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, "")
    .replace(/<\/?(?:p|div|li|br|h[1-6])\b[^>]*>/gi, "\n").replace(/<[^>]*>/g, "")
    .replace(/&nbsp;|&#160;/g, " ").replace(/&amp;/g, "&").trim();
  return text || null;
}


// Greenhouse exposes the scheduled application close timestamp on its individual
// published job endpoint. The list endpoint does not promise this field.
// Preserve the source's exact UTC instant rather than guessing a local timezone.
export function greenhousePublishedDeadline(value: unknown) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/.test(value) ||
      !Number.isFinite(Date.parse(value))) return null;
  const instant = new Date(value);
  if (instant.toISOString().replace(/\.\d{3}Z$/, "Z") !== value.replace(/\.\d+Z$/, "Z")) return null;
  return {
    status: "explicit" as const,
    supportingText: "Greenhouse application_deadline (UTC): " + value,
  };
}

// A small, explicit list of verified boards avoids requesting every job detail
// from every employer. Results are memoized separately from the 5-minute board
// cache and cannot turn a successful board into a failed one.
const DEADLINE_ENRICHED_BOARDS = new Set([
  "datasocietyresearchinstitute", "edmentum", "planetlabs",
  "samsungsemiconductor", "submittable", "cellsignalingtechnology79",
]);
const MAX_DETAIL_LOOKUPS_PER_BOARD = 80;
const DETAIL_TTL_MS = 60 * 60 * 1000;
const DETAIL_TIMEOUT_MS = 5_000;
const detailCache = new Map<string, { expiresAt: number; value: ReturnType<typeof greenhousePublishedDeadline> }>();
const detailInFlight = new Map<string, Promise<ReturnType<typeof greenhousePublishedDeadline>>>();
let detailActive = 0;
const detailQueue: Array<() => void> = [];

async function withDetailPermit<T>(work: () => Promise<T>, prioritize = false): Promise<T> {
  if (detailActive >= 4) await new Promise<void>(resolve => { if (prioritize) detailQueue.unshift(resolve); else detailQueue.push(resolve); });
  else detailActive++;
  try {
    return await work();
  } finally {
    const next = detailQueue.shift();
    if (next) next();
    else detailActive--;
  }
}

// Samsung publishes a deadline near the application form, outside the main
// job content. Only accept its exact role-specific deadline statement.
export function greenhouseFormDeadline(html: string) {
  const text = plainText(html)?.replace(/\s+/g, " ") ?? "";
  const statement = /\b(?:the\s+)?application deadline for this role is\s+[A-Za-z]+\s+\d{1,2},?\s+20\d{2}\b/i.exec(text)?.[0];
  if (!statement) return null;
  const evidence = detectApplicationDeadline(statement);
  return evidence.status === "explicit" && deadlineDate(evidence) ? evidence : null;
}

export async function readOfficialDeadline(boardId: string, jobId: string) {
  const key = boardId + ":" + jobId;
  const cached = detailCache.get(key);
  if (cached && cached.expiresAt > Date.now()) return cached.value;
  const pending = detailInFlight.get(key);
  if (pending) return pending;
  const retrieval = withDetailPermit(async () => {
    try {
      const url = `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(boardId)}/jobs/${encodeURIComponent(jobId)}`;
      const response = await fetch(url, { cache: "no-store", redirect: "error", signal: AbortSignal.timeout(DETAIL_TIMEOUT_MS) });
      if (!response.ok) return null;
      const payload: unknown = await response.json();
      if (!record(payload) || String(payload.id) !== jobId) return null;
      let value = greenhousePublishedDeadline(payload.application_deadline);
      if (!value && boardId === "samsungsemiconductor" && /^\d+$/.test(jobId)) {
        const fallback = await fetch(`https://job-boards.greenhouse.io/samsungsemiconductor/jobs/${encodeURIComponent(jobId)}`, { cache: "no-store", redirect: "error", signal: AbortSignal.timeout(DETAIL_TIMEOUT_MS) });
        if (fallback.ok) value = greenhouseFormDeadline(await fallback.text());
      }
      detailCache.set(key, { value, expiresAt: Date.now() + (value ? DETAIL_TTL_MS : 5 * 60 * 1000) });
      if (detailCache.size > 1500) {
        for (const [k, v] of detailCache) {
          if (v.expiresAt <= Date.now()) detailCache.delete(k);
        }
        if (detailCache.size > 1500) detailCache.delete(detailCache.keys().next().value!);
      }
      return value;
    } catch {
      return null; // Keep the original public listing and textual evidence.
    }
  }, boardId === "samsungsemiconductor");
  detailInFlight.set(key, retrieval);
  try {
    return await retrieval;
  } finally {
    detailInFlight.delete(key);
  }
}

export async function enrichGreenhouseDeadlines(employer: Employer, opportunities: Opportunity[], onUpdate?: (sourceId: string, evidence: NonNullable<Awaited<ReturnType<typeof readOfficialDeadline>>>) => void): Promise<Opportunity[]> {
  if (!DEADLINE_ENRICHED_BOARDS.has(employer.boardId)) return opportunities;
  // Enrich only dates that couldn't already be read from public board contents.
  const eligible = opportunities.filter(o => o.deadlineEvidence.status === "not-detected").slice(0, MAX_DETAIL_LOOKUPS_PER_BOARD);
  if (!eligible.length) return opportunities;
  const results = await Promise.all(eligible.map(async o => {
    const evidence = await readOfficialDeadline(employer.boardId, o.sourceId);
    if (evidence) onUpdate?.(o.sourceId, evidence);
    return evidence;
  }));
  const updated = new Map(eligible.flatMap((o, i) => results[i] ? [[o.sourceId, results[i]!]] : []));
  return opportunities.map(o => {
    const deadline = updated.get(o.sourceId);
    return deadline ? { ...o, deadlineEvidence: deadline } : o;
  });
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
      const title = string(job.title)!;
      const location = record(job.location) ? string(job.location.name) : null;
      const employmentEvidence = classifyEmployment(metadataClassification(job.metadata, ["employment type", "job type", "employment status"], normalizeEmployment), title, description);
      const workplaceEvidence = classifyWorkplace(metadataClassification(job.metadata, ["workplace type", "work arrangement", "work model"], normalizeWorkplace), title, location, description);
      opportunities.push({
        sourceProvider: employer.provider, boardId: employer.boardId, sourceId: String(job.id),
        companyName: employer.name, title,
        location,
        additionalLocations: null, country: null,
        employmentType: employmentEvidence.value,
        employmentEvidence,
        workplaceType: workplaceEvidence.value,
        workplaceEvidence,
        listingCreatedAt: null, description, deadlineEvidence: greenhousePublishedDeadline(job.application_deadline) ?? detectApplicationDeadline(description),
        sourceUrl, applicationUrl: sourceUrl,
      });
    }
    return { ok: true, opportunities };
  } catch {
    return { ok: false, error: "Unable to retrieve the Greenhouse job board." };
  }
}
