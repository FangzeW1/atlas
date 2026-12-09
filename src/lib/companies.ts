import type { OpportunityProvider } from "./types";

export type EmployerIndustry = "Music and entertainment" | "Financial services" | "Cybersecurity" | "Business software" | "Commerce" | "Cloud infrastructure" | "Developer tools" | "Energy" | "Transportation and logistics" | "Agriculture" | "Healthcare" | "Industrial manufacturing" | "Nonprofit research" | "Life sciences" | "Education technology" | "Earth observation" | "Semiconductors" | "Social impact software";

export type Employer = {
  name: string;
  provider: OpportunityProvider;
  boardId: string;
  industry?: EmployerIndustry;
  recruitmentSource?: string;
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
  { name: "Fervo Energy", provider: "greenhouse", boardId: "fervoenergy", industry: "Energy", recruitmentSource: "https://job-boards.greenhouse.io/fervoenergy" },
  { name: "Compeer Financial", provider: "greenhouse", boardId: "compeerfinancial", industry: "Financial services", recruitmentSource: "https://job-boards.greenhouse.io/compeerfinancial" },
  { name: "Arrive Logistics", provider: "lever", boardId: "arrivelogistics", industry: "Transportation and logistics", recruitmentSource: "https://jobs.lever.co/arrivelogistics" },
  { name: "Thea Energy", provider: "lever", boardId: "thea.energy", industry: "Energy", recruitmentSource: "https://jobs.lever.co/thea.energy" },
  { name: "ISO New England", provider: "greenhouse", boardId: "isonewenglandinc", industry: "Energy", recruitmentSource: "https://job-boards.greenhouse.io/isonewenglandinc" },
  { name: "Halter", provider: "ashby", boardId: "halter", industry: "Agriculture", recruitmentSource: "https://jobs.ashbyhq.com/halter" },
  { name: "Form Energy", provider: "ashby", boardId: "formenergy", industry: "Energy", recruitmentSource: "https://jobs.ashbyhq.com/formenergy" },
  { name: "Covera Health", provider: "ashby", boardId: "covera-health", industry: "Healthcare", recruitmentSource: "https://jobs.ashbyhq.com/covera-health" },
  { name: "Hadrian", provider: "ashby", boardId: "hadrian-automation", industry: "Industrial manufacturing", recruitmentSource: "https://jobs.ashbyhq.com/hadrian-automation" },
  { name: "Data & Society", provider: "greenhouse", boardId: "datasocietyresearchinstitute", industry: "Nonprofit research", recruitmentSource: "https://job-boards.greenhouse.io/datasocietyresearchinstitute" },
  { name: "Cell Signaling Technology", provider: "greenhouse", boardId: "cellsignalingtechnology79", industry: "Life sciences", recruitmentSource: "https://job-boards.greenhouse.io/cellsignalingtechnology79" },
  { name: "Edmentum", provider: "greenhouse", boardId: "edmentum", industry: "Education technology", recruitmentSource: "https://job-boards.greenhouse.io/edmentum" },
  { name: "Planet", provider: "greenhouse", boardId: "planetlabs", industry: "Earth observation", recruitmentSource: "https://job-boards.greenhouse.io/planetlabs" },
  { name: "Samsung Semiconductor", provider: "greenhouse", boardId: "samsungsemiconductor", industry: "Semiconductors", recruitmentSource: "https://job-boards.greenhouse.io/samsungsemiconductor" },
  { name: "Submittable", provider: "greenhouse", boardId: "submittable", industry: "Social impact software", recruitmentSource: "https://job-boards.greenhouse.io/submittable" },
] as const satisfies readonly Employer[];
