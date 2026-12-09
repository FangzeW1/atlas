import { retrieveAshbyOpportunities } from "./ashby";
import type { Employer } from "./companies";
import { retrieveGreenhouseOpportunities } from "./greenhouse";
import { retrieveLeverOpportunities } from "./lever";
import type { Opportunity, OpportunityProvider } from "./types";

export type BoardResult =
  | { ok: true; opportunities: Opportunity[] }
  | { ok: false; error: string };

type ProviderRetriever = (employer: Employer) => Promise<BoardResult>;

const retrievers: Record<OpportunityProvider, ProviderRetriever> = {
  ashby: retrieveAshbyOpportunities,
  lever: retrieveLeverOpportunities,
  greenhouse: retrieveGreenhouseOpportunities,
};

const MAX_CONCURRENT_RETRIEVALS = 5;
let active = 0;
const waiting: Array<() => void> = [];

export async function retrieveProviderOpportunities(employer: Employer): Promise<BoardResult> {
  if (active >= MAX_CONCURRENT_RETRIEVALS) {
    await new Promise<void>(resolve => waiting.push(resolve));
  } else {
    active++;
  }
  try {
    return await retrievers[employer.provider](employer);
  } finally {
    const next = waiting.shift();
    if (next) next();
    else active--;
  }
}
