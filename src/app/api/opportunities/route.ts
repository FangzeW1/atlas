import { EMPLOYERS } from "@/lib/companies";
import { retrieveLeverOpportunities } from "@/lib/lever";
import type { EmployerRetrievalStatus, Opportunity } from "@/lib/types";

export async function GET() {
  const results = await Promise.all(
    EMPLOYERS.map(async (employer) => {
      try {
        return {
          employer,
          result: await retrieveLeverOpportunities(employer),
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

  const opportunities: Opportunity[] = [];
  const employerStatuses: EmployerRetrievalStatus[] = [];

  for (const { employer, result } of results) {
    if (result.ok) {
      opportunities.push(...result.opportunities);
      employerStatuses.push({
        companyName: employer.name,
        sourceProvider: employer.provider,
        boardId: employer.boardId,
        status: "success",
        opportunityCount: result.opportunities.length,
      });
    } else {
      employerStatuses.push({
        companyName: employer.name,
        sourceProvider: employer.provider,
        boardId: employer.boardId,
        status: "failed",
        opportunityCount: 0,
        error: result.error,
      });
    }
  }

  return Response.json({
    retrievedAt: new Date().toISOString(),
    totalCount: opportunities.length,
    employers: employerStatuses,
    opportunities,
  });
}
