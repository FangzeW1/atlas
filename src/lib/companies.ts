import type { OpportunityProvider } from "./types";

export type Employer = {
  name: string;
  provider: OpportunityProvider;
  boardId: string;
};

export const EMPLOYERS = [
  { name: "Duetti", provider: "lever", boardId: "duetti" },
  { name: "Syntax Data", provider: "lever", boardId: "syntax" },
] as const satisfies readonly Employer[];
