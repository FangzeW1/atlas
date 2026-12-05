export type OpportunityProvider = "lever";

export type Opportunity = {
  sourceProvider: OpportunityProvider;
  sourceId: string;
  companyName: string;
  title: string;
  location: string | null;
  additionalLocations: string[] | null;
  country: string | null;
  employmentType: string | null;
  workplaceType: string | null;
  listingCreatedAt: string | null;
  description: string | null;
  sourceUrl: string | null;
  applicationUrl: string | null;
};

export type EmployerRetrievalStatus = {
  companyName: string;
  sourceProvider: OpportunityProvider;
  boardId: string;
  status: "success" | "failed";
  opportunityCount: number;
  error?: string;
};
