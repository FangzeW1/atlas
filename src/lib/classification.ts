export type ClassificationOrigin = "provider" | "title" | "location" | "description" | "not-specified";
export type ClassificationEvidence = { value: string | null; origin: ClassificationOrigin; supportingText: string | null; conflict: boolean };

function normalizedWorkplace(value: string | null): string | null {
  const key = value?.trim().replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase().replace(/[ _-]+/g, " ");
  if (key === "remote" || key === "fully remote") return "remote";
  if (key === "hybrid") return "hybrid";
  if (["on site", "onsite", "in person", "in office"].includes(key ?? "")) return "on-site";
  return null;
}
export const normalizeWorkplace = normalizedWorkplace;
export function normalizeEmployment(value: string | null): string | null {
  const key = value?.trim().replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase().replace(/[ _-]+/g, " ");
  if (key === "full time" || key === "fulltime") return "Full-time";
  if (key === "part time" || key === "parttime") return "Part-time";
  if (key === "intern" || key === "internship") return "Internship";
  if (key === "contract" || key === "contractor") return "Contract";
  if (key === "temporary") return "Temporary";
  return null;
}

type Candidate = { value: string; origin: ClassificationOrigin; supportingText: string };
const empty: ClassificationEvidence = { value: null, origin: "not-specified", supportingText: null, conflict: false };
function settle(candidates: Candidate[]): ClassificationEvidence {
  if (!candidates.length) return { ...empty };
  const distinct = new Set(candidates.map(c => c.value));
  if (distinct.size !== 1) return { ...empty, conflict: true };
  return { value: candidates[0].value, origin: candidates[0].origin, supportingText: candidates[0].supportingText, conflict: false };
}
function choose(provider: string | null, title: Candidate[], location: Candidate[], description: Candidate[]): ClassificationEvidence {
  // A recognized provider field is authoritative unless its own fields conflict.
  if (provider) return { value: provider, origin: "provider", supportingText: provider, conflict: false };
  // Do not promote a weaker, contradictory description over title/location evidence.
  return settle([...title, ...location, ...description]);
}
function workplaceCandidates(text: string, origin: "title" | "location"): Candidate[] {
  const candidates: Candidate[] = [];
  const aliases = "(?:fully\\s+remote|remote|hybrid|on[- ]?site|in[- ]person|in[- ]office)";
  const expression = new RegExp("(?:^|[(/,|–—-]\\s*)(" + aliases + ")(?=$|[\\s),/|–—-])", "gi");
  for (const match of text.matchAll(expression)) {
    if (/\b(?:remote|hybrid)\s+(?:sensing|cloud)\b/i.test(text.slice(match.index, match.index + match[0].length + 25))) continue;
    const value = normalizeWorkplace(match[1]);
    if (value) candidates.push({ value, origin, supportingText: match[0].trim() });
  }
  // Only accept a standalone trailing workplace label, never Remote Sensing / Hybrid Cloud.
  const suffix = text.match(/(?:^|\s)(fully remote|remote|hybrid|on[- ]?site|in[- ]person|in[- ]office)\s*$/i);
  if (suffix && !/\b(?:remote|hybrid)\s+(?:sensing|cloud)\b/i.test(text)) {
    const value = normalizeWorkplace(suffix[1]);
    if (value) candidates.push({ value, origin, supportingText: suffix[1] });
  }
  return candidates;
}
function workplaceDescription(text: string): Candidate[] {
  const candidates: Candidate[] = [];
  const pattern = /\b(?:this (?:role|position|job) is|workplace type\s*:|work arrangement\s*:|work location\s*:)\s*(?:a\s+)?(fully remote|remote|hybrid|on[- ]?site|in[- ]person|in[- ]office)\b(?!\s+(?:eligible|optional|or|and|depending|possible|if|subject|may|when|available|not|only if))/gi;
  for (const match of text.matchAll(pattern)) {
    const before = text.slice(Math.max(0, match.index - 35), match.index);
    if (/\b(?:not|never|no|unless)\s*$/i.test(before)) continue;
    const value = normalizeWorkplace(match[1]);
    if (value) candidates.push({ value, origin: "description", supportingText: match[0] });
  }
  return candidates;
}
export function classifyWorkplace(provider: string | null, title: string, location: string | null, description: string | null): ClassificationEvidence {
  return choose(normalizeWorkplace(provider), workplaceCandidates(title, "title"), workplaceCandidates(location ?? "", "location"), workplaceDescription(description ?? ""));
}
export function inferWorkplace(title: string, location: string | null, description: string | null): string | null {
  return classifyWorkplace(null, title, location, description).value;
}

function employmentTitle(title: string): Candidate[] {
  const matches: Candidate[] = [];
  // Roles managing an internship program are not automatically internships.
  if (/\b(?:intern|internship)\b/i.test(title) &&
      !/\b(?:intern|internship)\s+(?:program|coordinator|manager|recruiter|recruitment|supervisor)\b/i.test(title) &&
      !/\b(?:coordinator|manager|recruiter|supervisor)\s+(?:of\s+)?(?:the\s+)?internship\b/i.test(title)) {
    matches.push({ value: "Internship", origin: "title", supportingText: title });
  }
  for (const match of title.matchAll(/\b(full[- ]time|part[- ]time|temporary)\b/gi)) {
    const value = normalizeEmployment(match[1]);
    if (value) matches.push({ value, origin: "title", supportingText: match[0] });
  }
  if (/(?:^contract\s*[-:|]|\(contract\)|[-–—|]\s*contract\s*$)/i.test(title)) matches.push({ value: "Contract", origin: "title", supportingText: "Contract" });
  return matches;
}
function employmentDescription(text: string): Candidate[] {
  const matches: Candidate[] = [];
  const pattern = /\b(?:employment type\s*:|job type\s*:|this is a|this (?:role|position|job) is a)\s*(full[- ]time|part[- ]time|contract|temporary|internship)\b(?=\s*(?:position|role|job|[.\n]|$))(?!\s+(?:or|if|may|possible|eligible))/gi;
  for (const match of text.matchAll(pattern)) {
    const before = text.slice(Math.max(0, match.index - 35), match.index);
    if (/\b(?:not|never|no|unless)\s*$/i.test(before)) continue;
    const value = normalizeEmployment(match[1]);
    if (value) matches.push({ value, origin: "description", supportingText: match[0] });
  }
  return matches;
}
export function classifyEmployment(provider: string | null, title: string, description: string | null): ClassificationEvidence {
  return choose(normalizeEmployment(provider), employmentTitle(title), [], employmentDescription(description ?? ""));
}
export function inferEmployment(title: string, description: string | null): string | null {
  return classifyEmployment(null, title, description).value;
}
