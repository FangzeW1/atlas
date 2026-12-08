import type { OpportunityProvider } from "./types";

export type Employer = {
  name: string;
  provider: OpportunityProvider;
  boardId: string;
};

export const EMPLOYERS = [
  { name: "Duetti", provider: "lever", boardId: "duetti" },
  { name: "Syntax Data", provider: "lever", boardId: "syntax" },
  { name: "CertiK", provider: "lever", boardId: "certik" },
  { name: "Drivetrain", provider: "lever", boardId: "drivetrain" },
  { name: "ShopBack", provider: "lever", boardId: "shopback-2" },
] as const satisfies readonly Employer[];
