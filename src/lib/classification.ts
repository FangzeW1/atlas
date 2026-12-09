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
  return value;
}

function unique(matches: string[]): string | null {
  const values = [...new Set(matches)];
  return values.length === 1 ? values[0] : null;
}

export function inferWorkplace(title: string, location: string | null, description: string | null): string | null {
  const matches: string[] = [];
  for (const value of [title, location ?? ""]) {
    for (const match of value.matchAll(/(?:^|[(/,|–—-]\s*|\s)(remote|hybrid|on[- ]?site|in[- ]person)(?=$|[),/|–—-])/gi)) {
      const normalized = normalizeWorkplace(match[1]);
      if (normalized) matches.push(normalized);
    }
  }
  for (const match of (description ?? "").matchAll(/\b(?:this (?:role|position|job) is|workplace type\s*:|work arrangement\s*:)\s*(?:a\s+)?(fully remote|remote|hybrid|on[- ]?site|in[- ]person)\b/gi)) {
    const normalized = normalizeWorkplace(match[1]);
    if (normalized) matches.push(normalized);
  }
  return unique(matches);
}

export function inferEmployment(title: string, description: string | null): string | null {
  const matches: string[] = [];
  if (/\b(?:intern|internship)\b/i.test(title)) matches.push("Internship");
  for (const match of title.matchAll(/\b(full[- ]time|part[- ]time|contract|temporary)\b/gi)) {
    const normalized = normalizeEmployment(match[1]);
    if (normalized) matches.push(normalized);
  }
  for (const match of (description ?? "").matchAll(/\b(?:employment type\s*:|this is a)\s*(full[- ]time|part[- ]time|contract|temporary|internship)(?=\s*(?:position|role|job|[.\n]|$))/gi)) {
    const normalized = normalizeEmployment(match[1]);
    if (normalized) matches.push(normalized);
  }
  return unique(matches);
}
