import type { Employer } from "./companies";
import { retrieveLeverOpportunities } from "./lever";
import type { Opportunity, OpportunityProvider } from "./types";

export type BoardResult =
  | { ok: true; opportunities: Opportunity[] }
  | { ok: false; error: string };

type ProviderRetriever = (employer: Employer) => Promise<BoardResult>;

const retrievers: Record<OpportunityProvider, ProviderRetriever> = {
  lever: retrieveLeverOpportunities,
};

export async function retrieveProviderOpportunities(employer: Employer): Promise<BoardResult> {
  return retrievers[employer.provider](employer);
}
