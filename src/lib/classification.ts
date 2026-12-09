export function normalizeWorkplace(value: string | null): string | null {
  const key = value?.trim().toLowerCase().replace(/[ _-]+/g, " ");
  if (key === "remote" || key === "fully remote") return "remote";
  if (key === "hybrid") return "hybrid";
  if (key === "on site" || key === "onsite" || key === "in person" || key === "in office") return "on-site";
  return null;
}

export function normalizeEmployment(value: string | null): string | null {
  const key = value?.trim().toLowerCase().replace(/[ _-]+/g, " ");
  if (key === "full time" || key === "fulltime") return "Full-time";
  if (key === "part time" || key === "parttime") return "Part-time";
  if (key === "intern" || key === "internship") return "Internship";
  if (key === "contract" || key === "contractor") return "Contract";
  if (key === "temporary") return "Temporary";
  return null;
}

function unique(matches: string[]): string | null {
  const values = [...new Set(matches)];
  return values.length === 1 ? values[0] : null;
}

export function inferWorkplace(title: string, location: string | null, description: string | null): string | null {
  const matches: string[] = [];
  for (const value of [title, location ?? ""]) {
    for (const match of value.matchAll(/(?:^\s*(?=(?:remote|hybrid|on[- ]?site|in[- ]person|in[- ]office)\s*$)|[(/,|–—-]\s*)(remote|hybrid|on[- ]?site|in[- ]person|in[- ]office)(?=$|[\s),/|–—-])/gi)) {
      const normalized = normalizeWorkplace(match[1]);
      if (normalized) matches.push(normalized);
    }
    const suffix = value.match(/\s(remote|hybrid|on[- ]?site|in[- ]person|in[- ]office)\s*$/i);
    if (suffix) matches.push(normalizeWorkplace(suffix[1])!);
  }
  if (matches.length) return unique(matches);
  for (const match of (description ?? "").matchAll(/\b(?:this (?:role|position|job) is|workplace type\s*:|work arrangement\s*:|work location\s*:)\s*(?:a\s+)?(fully remote|remote|hybrid|on[- ]?site|in[- ]person|in[- ]office)\b(?!\s+(?:eligible|optional|or|and|depending|possible|if|subject|may|when|available))/gi)) {
    const normalized = normalizeWorkplace(match[1]);
    if (normalized) matches.push(normalized);
  }
  return unique(matches);
}

export function inferEmployment(title: string, description: string | null): string | null {
  const matches: string[] = [];
  if (/\b(?:intern|internship)\b/i.test(title) && !/\b(?:intern|internship)\s+(?:program|coordinator|manager|recruiter|recruitment|supervisor)\b/i.test(title)) matches.push("Internship");
  for (const match of title.matchAll(/\b(full[- ]time|part[- ]time|temporary)\b/gi)) {
    const normalized = normalizeEmployment(match[1]);
    if (normalized) matches.push(normalized);
  }
  if (/(?:^contract\s*[-:|]|\(contract\)|[-–—|]\s*contract\s*$)/i.test(title)) matches.push("Contract");
  if (matches.length) return unique(matches);
  for (const match of (description ?? "").matchAll(/\b(?:employment type\s*:|job type\s*:|this is a|this (?:role|position|job) is a)\s*(full[- ]time|part[- ]time|contract|temporary|internship)(?=\s*(?:position|role|job|[.\n]|$))/gi)) {
    const normalized = normalizeEmployment(match[1]);
    if (normalized) matches.push(normalized);
  }
  return unique(matches);
}
