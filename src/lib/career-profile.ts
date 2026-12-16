import type { Opportunity, TemporaryCareerProfile } from "./types";

export const analysisRequestLimits = {
  careerInterests: 1_000,
  skillCount: 30,
  skillLength: 120,
  experience: 2_000,
  education: 1_500,
  requestSize: 12_000,
} as const;

export type ProfileDraft = {
  careerInterests: string;
  skills: string;
  experience: string;
  education: string;
};

export function prepareCareerProfile(draft: ProfileDraft):
  | { profile: TemporaryCareerProfile; error?: never }
  | { profile?: never; error: string } {
  const limits = analysisRequestLimits;
  const careerInterests = draft.careerInterests.trim();
  const skills = draft.skills.split(",").map((skill) => skill.trim()).filter(Boolean);
  const experience = draft.experience.trim();
  const education = draft.education.trim();

  if (!careerInterests && !skills.length && !experience && !education) return { error: "Add at least one profile detail to analyze a listing." };
  if (careerInterests.length > limits.careerInterests) {
    return { error: `Keep career interests to ${limits.careerInterests} characters or fewer.` };
  }
  if (skills.length > limits.skillCount || skills.some((skill) => skill.length > limits.skillLength)) {
    return { error: `Enter up to ${limits.skillCount} skills, each ${limits.skillLength} characters or fewer.` };
  }
  if (experience.length > limits.experience || education.length > limits.education) {
    return { error: "Shorten your experience or education to the field limits." };
  }

  return {
    profile: {
      careerInterests,
      skills,
      ...(experience ? { experience } : {}),
      ...(education ? { education } : {}),
    },
  };
}

export function serializeAnalysisRequest(
  opportunity: Pick<Opportunity, "sourceProvider" | "companyName" | "sourceId">,
  profile: TemporaryCareerProfile,
) {
  const body = JSON.stringify({
    sourceProvider: opportunity.sourceProvider,
    employer: opportunity.companyName,
    sourceId: opportunity.sourceId,
    profile,
  });
  // Content-Length is measured in bytes, which can exceed the string length.
  return new TextEncoder().encode(body).length <= analysisRequestLimits.requestSize ? body : null;
}
