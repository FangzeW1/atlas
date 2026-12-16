import { analysisRequestLimits, type ProfileDraft } from "./career-profile";
import type { ResumeExtraction } from "./resume-import";

/** Only evidence-validated fields are applied. Preserve manually entered interests. */
export function mergeResumeProfile(draft: ProfileDraft, extraction: ResumeExtraction, replace: boolean): ProfileDraft {
  const next = { ...draft };
  const safeValue = (value: string) => !/\[(?:NAME|EMAIL|PHONE|URL|PROFILE LINK|ADDRESS|IDENTIFIER|PERSONAL DETAILS)\]|https?:\/\/|\b[\w.%+-]+@[\w.-]+\.[a-z]{2,}\b|\b\d{3}[-. ]\d{3}[-. ]\d{4}\b/i.test(value);
  const importedSkills = extraction.skills.map(item => item.value.trim()).filter(value => value && safeValue(value) && value.length <= analysisRequestLimits.skillLength && !value.includes(","));
  if (importedSkills.length) {
    const existing = replace ? [] : draft.skills.split(",").map(skill => skill.trim()).filter(Boolean);
    const unique = new Map<string, string>();
    for (const value of [...existing, ...importedSkills]) if (!unique.has(value.toLowerCase())) unique.set(value.toLowerCase(), value);
    // Do not truncate the user's existing skills if already beyond the limit.
    if (existing.length <= analysisRequestLimits.skillCount) next.skills = [...unique.values()].slice(0, analysisRequestLimits.skillCount).join(", ");
  }
  for (const key of ["education", "experience"] as const) {
    const imported = extraction[key].map(item => item.value.split("\n").filter(line => !/^[-_─—–=•*\s]{3,}$/.test(line.trim())).join("\n").trim()).filter(value => value && safeValue(value)).join("\n");
    if (imported && (replace || !draft[key].trim())) next[key] = imported.slice(0, analysisRequestLimits[key]);
  }
  return next;
}
