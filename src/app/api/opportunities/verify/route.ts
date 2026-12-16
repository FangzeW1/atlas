import { verifyOpportunityAvailability } from "../../../../lib/availability";
import { EMPLOYERS } from "../../../../lib/companies";
import { readOfficialDeadline } from "../../../../lib/greenhouse";
import { retrieveProviderOpportunities } from "../../../../lib/providers";

export async function POST(request: Request) {
  const params = new URL(request.url).searchParams;
  const employer = EMPLOYERS.find(
    (entry) =>
      entry.name === params.get("employer") &&
      entry.provider === params.get("sourceProvider"),
  );
  const sourceId = params.get("sourceId");
  if (!employer || !sourceId) {
    return Response.json({ error: "invalid_listing" }, { status: 400 });
  }

  const retrieval = await retrieveProviderOpportunities(employer);
  if (!retrieval.ok) {
    return Response.json({ error: "listing_retrieval_failed" }, { status: 502 });
  }

  const opportunity = retrieval.opportunities.find((item) => item.sourceId === sourceId);
  if (!opportunity) {
    return Response.json({ error: "listing_not_found" }, { status: 404 });
  }

  const availability = await verifyOpportunityAvailability(opportunity);
  const deadlineEvidence = opportunity.deadlineEvidence.status === "not-detected" && employer.boardId === "samsungsemiconductor"
    ? await readOfficialDeadline(employer.boardId, sourceId) : opportunity.deadlineEvidence;
  return Response.json({ ...availability, ...(deadlineEvidence ? { deadlineEvidence } : {}) });
}
