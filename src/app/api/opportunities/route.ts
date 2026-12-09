import { compareDeadlines } from "../../../lib/deadline";
import { EMPLOYERS } from "../../../lib/companies";
import { retrieveDiscoveryBoard } from "../../../lib/discovery-boards";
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
          result: await retrieveDiscoveryBoard(employer),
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
    if (result.ok) {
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

  return Response.json({
    retrievedAt: new Date().toISOString(),
    totalCount: opportunities.length,
    retrievedCount: retrievedOpportunities.length,
    filteredCount: opportunities.length,
    employers: employerStatuses,
    opportunities,
  });
}
