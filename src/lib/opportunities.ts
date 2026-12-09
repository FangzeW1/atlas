import { matchesDeadlineFilter } from "./deadline";
import { normalizeWorkplace, normalizeEmployment } from "./classification";
import type { Opportunity, OpportunityFilters } from "./types";

const INTERNSHIP_TERM = /\bintern(?:ship)?s?\b/i;

function matchesText(value: string | null, query: string): boolean {
  return value?.toLowerCase().includes(query.toLowerCase()) ?? false;
}

function isInternship(opportunity: Opportunity): boolean {
  return (
    INTERNSHIP_TERM.test(opportunity.employmentType ?? "") ||
    INTERNSHIP_TERM.test(opportunity.title)
  );
}

function matchesEmploymentType(
  opportunity: Opportunity,
  filter: string,
): boolean {
  if (filter.toLowerCase() === "unknown") return !opportunity.employmentType && !isInternship(opportunity);
  if (INTERNSHIP_TERM.test(filter)) {
    return isInternship(opportunity);
  }

  return normalizeEmployment(opportunity.employmentType)?.toLowerCase() === normalizeEmployment(filter)?.toLowerCase();
}

export function filterOpportunities(
  opportunities: Opportunity[],
  filters: OpportunityFilters,
): Opportunity[] {
  const employmentType = filters.employmentType?.trim();
  const location = filters.location?.trim();
  const workplaceType = filters.workplaceType?.trim();
  const industry = filters.industry?.trim().toLowerCase();
  const careerKeyword = filters.careerKeyword?.trim();
  const deadline = filters.deadline?.trim();
  const today = new Date().toISOString().slice(0, 10);

  if (!employmentType && !location && !workplaceType && !careerKeyword && !industry && !deadline) {
    return opportunities;
  }

  return opportunities.filter((opportunity) => {
    if (industry && opportunity.industry?.toLowerCase() !== industry) return false;
    if (deadline && !matchesDeadlineFilter(opportunity.deadlineEvidence, deadline, today)) return false;
    if (
      employmentType &&
      !matchesEmploymentType(opportunity, employmentType)
    ) {
      return false;
    }

    if (
      location &&
      ![
        opportunity.location,
        ...(opportunity.additionalLocations ?? []),
        opportunity.country,
      ].some((value) => matchesText(value, location))
    ) {
      return false;
    }

    if (
      workplaceType &&
      (workplaceType.toLowerCase() === "unknown" ? normalizeWorkplace(opportunity.workplaceType) !== null : normalizeWorkplace(opportunity.workplaceType) !== normalizeWorkplace(workplaceType) || normalizeWorkplace(workplaceType) === null)
    ) {
      return false;
    }

    if (
      careerKeyword &&
      !matchesText(opportunity.title, careerKeyword) &&
      !matchesText(opportunity.description, careerKeyword)
    ) {
      return false;
    }

    return true;
  });
}
