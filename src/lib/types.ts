export type OpportunityProvider = "lever" | "greenhouse";

export type DeadlineEvidence =
  | { status: "explicit"; supportingText: string }
  | { status: "rolling"; supportingText: string }
  | { status: "not-detected"; supportingText: null };

export type Opportunity = {
  sourceProvider: OpportunityProvider;
  boardId: string;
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
  deadlineEvidence: DeadlineEvidence;
  sourceUrl: string | null;
  applicationUrl: string | null;
};

export type OpportunityFilters = {
  employmentType?: string;
  location?: string;
  workplaceType?: string;
  careerKeyword?: string;
};

export type AvailabilityVerification = {
  status: "reachable" | "unavailable" | "inconclusive";
  checkedAt: string;
  httpStatus?: number;
};

export type TemporaryCareerProfile = {
  careerInterests: string;
  skills: string[];
  experience?: string;
  education?: string;
};

export type QualificationAssessment = {
  requirement: string;
  classification: "required" | "preferred" | "unspecified";
  status: "supported" | "partial" | "unknown" | "potential-mismatch";
  jobExcerpt: string;
  profileExcerpt: string | null;
  explanation: string;
};

export type OpportunityAnalysis = {
  careerAlignmentExplanation: string;
  matchingSkillsAndExperience: {
    item: string;
    profileExcerpt: string;
    jobExcerpt: string;
  }[];
  qualificationRequirements: {
    requirement: string;
    jobExcerpt: string;
  }[];
  potentialGaps: {
    requirement: string;
    jobExcerpt: string;
    profileExcerpt: string | null;
    status: "not-mentioned" | "does-not-match";
  }[];
  supportingExcerpts: string[];
  importantUncertainties: string[];
};

export type OpportunityAnalysisResponse = {
  opportunity: {
    sourceProvider: OpportunityProvider;
    employer: string;
    sourceId: string;
    title: string;
  };
  deadlineEvidence: DeadlineEvidence;
  availabilityVerification: AvailabilityVerification;
  analysis: OpportunityAnalysis;
};

export type EmployerRetrievalStatus = {
  companyName: string;
  sourceProvider: OpportunityProvider;
  boardId: string;
  status: "success" | "failed";
  retrievedCount: number;
  filteredCount: number;
  opportunityCount: number;
  error?: string;
};
