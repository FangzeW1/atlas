import { compareDeadlines, deadlineDate } from "../../../lib/deadline";
import { EMPLOYERS } from "../../../lib/companies";
import { isDiscoveryBoardUpdating, retrieveDiscoveryBoard } from "../../../lib/discovery-boards";
import { filterOpportunities } from "../../../lib/opportunities";
import type {
  EmployerRetrievalStatus,
  Opportunity,
  OpportunityFilters,
} from "../../../lib/types";

function readFilter(searchParams: URLSearchParams, name: string) {
  const value = searchParams.get(name)?.trim();
  return value ? value : undefined;
}

// Bound the first response independently of the slower provider timeouts.
const RESPONSE_BUDGET_MS = 4_500;
async function withinBudget<T>(work: Promise<T>): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([work, new Promise<null>(resolve => { timer = setTimeout(() => resolve(null), RESPONSE_BUDGET_MS); })]);
  } finally { if (timer) clearTimeout(timer); }
}

export async function GET(request: Request) {
  const searchParams = new URL(request.url).searchParams;
  const filters: OpportunityFilters = {
    employmentType: readFilter(searchParams, "employmentType"),
    location: readFilter(searchParams, "location"),
    workplaceType: readFilter(searchParams, "workplaceType"),
    careerKeyword: readFilter(searchParams, "careerKeyword"),
    industry: readFilter(searchParams, "industry"),
    deadline: readFilter(searchParams, "deadline"),
  };
  const results = await Promise.all(
    EMPLOYERS.map(async (employer) => {
      try {
        return {
          employer,
          result: await withinBudget(retrieveDiscoveryBoard(employer, true)),
        };
      } catch {
        return {
          employer,
          result: {
            ok: false as const,
            error: "An unexpected error occurred while retrieving this job board.",
          },
        };
      }
    }),
  );

  const retrievedOpportunities: Opportunity[] = [];
  const opportunities: Opportunity[] = [];
  const employerStatuses: EmployerRetrievalStatus[] = [];

  for (const { employer, result } of results) {
    if (result === null) {
      employerStatuses.push({
        companyName: employer.name, sourceProvider: employer.provider, boardId: employer.boardId,
        status: "pending", retrievedCount: 0, filteredCount: 0, opportunityCount: 0,
      });
    } else if (result.ok) {
      const classified = result.opportunities.map(opportunity => ({ ...opportunity, industry: employer.industry }));
      retrievedOpportunities.push(...classified);
      const filteredCount = filterOpportunities(
        classified,
        filters,
      );
      opportunities.push(...filteredCount);
      employerStatuses.push({
        companyName: employer.name,
        sourceProvider: employer.provider,
        boardId: employer.boardId,
        status: "success",
        retrievedCount: result.opportunities.length,
        filteredCount: filteredCount.length,
        opportunityCount: filteredCount.length,
      });
    } else {
      employerStatuses.push({
        companyName: employer.name,
        sourceProvider: employer.provider,
        boardId: employer.boardId,
        status: "failed",
        retrievedCount: 0,
        filteredCount: 0,
        opportunityCount: 0,
        error: result.error,
      });
    }
  }

  const today = new Date().toISOString().slice(0, 10);
  const sort = readFilter(searchParams, "sort");
  if (sort === "newest") {
    opportunities.sort((a, b) => (b.listingCreatedAt ?? "").localeCompare(a.listingCreatedAt ?? ""));
  } else if (sort === "employer") {
    opportunities.sort((a, b) => a.companyName.localeCompare(b.companyName) || a.title.localeCompare(b.title));
  } else {
    opportunities.sort((a, b) => compareDeadlines(a.deadlineEvidence, b.deadlineEvidence, today));
  }

  // Measured from returned source evidence, never estimated from posting dates.
  const deadlineStats = {
    confirmedUpcoming: opportunities.filter(o => o.deadlineEvidence.status === "explicit" && (deadlineDate(o.deadlineEvidence) ?? "") >= today).length,
    priority: opportunities.filter(o => o.deadlineEvidence.status === "priority").length,
    conditional: opportunities.filter(o => o.deadlineEvidence.status === "conditional").length,
    rolling: opportunities.filter(o => o.deadlineEvidence.status === "rolling" || o.deadlineEvidence.status === "open-until-filled").length,
    noPublishedDeadline: opportunities.filter(o => o.deadlineEvidence.status === "not-detected").length,
    incompleteDate: opportunities.filter(o => ["explicit", "priority", "conditional"].includes(o.deadlineEvidence.status) && !deadlineDate(o.deadlineEvidence)).length,
    pastPublishedDate: opportunities.filter(o => !!deadlineDate(o.deadlineEvidence) && deadlineDate(o.deadlineEvidence)! < today).length,
  };

  // Server-only diagnostics: never include evidence excerpts or coverage in public API payloads.
  const coverage = Object.values(retrievedOpportunities.reduce((byProvider, job) => {
    const key = job.sourceProvider;
    const stat = byProvider[key] ??= { provider: key, total: 0, employmentSpecified: 0, workplaceSpecified: 0, conflicts: 0 };
    stat.total++;
    if (job.employmentType) stat.employmentSpecified++;
    if (job.workplaceType) stat.workplaceSpecified++;
    if (job.employmentEvidence?.conflict || job.workplaceEvidence?.conflict) stat.conflicts++;
    return byProvider;
  }, {} as Record<string, { provider: string; total: number; employmentSpecified: number; workplaceSpecified: number; conflicts: number }>));
  if (process.env.ATLAS_METADATA_DIAGNOSTICS === "1") console.info("[metadata-coverage]", JSON.stringify(coverage));

  return Response.json({
    retrievedAt: new Date().toISOString(),
    updating: employerStatuses.some(e => e.status === "pending") || EMPLOYERS.some(isDiscoveryBoardUpdating),
    deadlineStats,
    totalCount: opportunities.length,
    retrievedCount: retrievedOpportunities.length,
    filteredCount: opportunities.length,
    employers: employerStatuses,
    opportunities: opportunities.map(({ employmentEvidence: _employmentEvidence, workplaceEvidence: _workplaceEvidence, ...job }) => job),
  });
}
