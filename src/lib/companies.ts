import type { OpportunityProvider } from "./types";

export type EmployerIndustry = "Music and entertainment" | "Financial services" | "Cybersecurity" | "Business software" | "Commerce" | "Cloud infrastructure" | "Developer tools";

export type Employer = {
  name: string;
  provider: OpportunityProvider;
  boardId: string;
  industry?: EmployerIndustry;
};

export const EMPLOYERS = [
  { name: "Duetti", provider: "lever", boardId: "duetti", industry: "Music and entertainment" },
  { name: "Syntax Data", provider: "lever", boardId: "syntax", industry: "Financial services" },
  { name: "CertiK", provider: "lever", boardId: "certik", industry: "Cybersecurity" },
  { name: "Drivetrain", provider: "lever", boardId: "drivetrain", industry: "Business software" },
  { name: "ShopBack", provider: "lever", boardId: "shopback-2", industry: "Commerce" },
  { name: "CoreWeave", provider: "greenhouse", boardId: "coreweave", industry: "Cloud infrastructure" },
  { name: "Grafana Labs", provider: "greenhouse", boardId: "grafanalabs", industry: "Developer tools" },
  { name: "Chainguard", provider: "greenhouse", boardId: "chainguard", industry: "Cybersecurity" },
] as const satisfies readonly Employer[];
