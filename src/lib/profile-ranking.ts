import type { ProfileDraft } from "./career-profile";
import type { Opportunity } from "./types";

// Word boundaries instead of substring matching: Java must not match JavaScript.
// Normalize common technology spellings while keeping C++, C# and .NET distinct.
const ignored = new Set(("a an and are as at be been but by can could do for from had has have i in into is it its me my of on or our so that the their them they this to up us was we were what when where which who will with would you your looking seeking work working worked experience experienced skills skill knowledge strong excellent good ability able using use used develop developed project projects team teams company role roles job jobs position positions years year degree bachelor bachelors master masters science university college student education opportunity opportunities including related relevant full time part new advanced various multiple responsible responsibilities requirements preferred required professional professionals help based build building built create created").split(" "));

function normalize(text: string) {
  return text.normalize("NFKC").toLowerCase()
    .replace(/<[^>]*>/g, " ").replace(/&(?:nbsp|amp|lt|gt|quot|#\d+);/g, " ")
    .replace(/\bc\s*\+\+/g, " cplusplus ").replace(/\bc\s*#/g, " csharp ")
    .replace(/\bc\s+sharp\b/g, " csharp ").replace(/\bc\s+plus\s+plus\b/g, " cplusplus ")
    .replace(/\.net\b/g, " dotnet ").replace(/\bnode[.\s-]?js\b/g, " nodejs ")
    .replace(/\breact[.\s-]?js\b/g, " react ").replace(/\bnext[.\s-]?js\b/g, " nextjs ")
    .replace(/\bjava[\s-]+script\b/g, " javascript ")
    .replace(/[^\p{L}\p{N}]+/gu, " ").trim().replace(/\s+/g, " ");
}

function words(text: string) {
  return normalize(text).split(" ").filter(w => w.length > 1 && !ignored.has(w) && !/^\d+$/.test(w));
}

type Term = { text: string; label: string; weight: number };
export function profileTerms(draft: ProfileDraft): Term[] {
  const terms = new Map<string, Term>();
  function add(text: string, label: string, weight: number) {
    if (text && (!terms.has(text) || terms.get(text)!.weight < weight)) terms.set(text, { text, label, weight });
  }
  for (const skill of draft.skills.split(",").slice(0, 30)) {
    const label = skill.trim().slice(0, 120);
    const text = normalize(label);
    // Single-letter technical skills (R, C) are allowed only as explicit skills.
    if (text && (words(label).length || /^[rc]$/.test(text))) add(text, label, 6);
  }
  for (const [source, weight, limit] of [
    [draft.careerInterests, 4, 24], [draft.experience, 1.5, 32], [draft.education, 1.2, 16],
  ] as const) {
    for (const word of [...new Set(words(source))].slice(0, limit)) add(word, word, weight);
  }
  return [...terms.values()];
}

type IndexedJob = { opportunity: Opportunity; title: string; description: string; titleWords: Set<string>; descriptionWords: Set<string> };
export function indexOpportunities(opportunities: Opportunity[]): IndexedJob[] {
  return opportunities.map(opportunity => {
    const title = normalize(opportunity.title);
    const description = normalize(opportunity.description ?? "");
    return { opportunity, title: ` ${title} `, description: ` ${description} `,
      titleWords: new Set(title.split(" ")), descriptionWords: new Set(description.split(" ")) };
  });
}

export type RankedOpportunity = { opportunity: Opportunity; score: number; matchedTerms: string[] };

export function rankOpportunities(index: IndexedJob[], terms: Term[]): RankedOpportunity[] {
  const frequency = new Map<string, number>();
  const matches = index.map(job => {
    const hits = terms.flatMap(term => {
      const phrase = term.text.includes(" ");
      const inTitle = phrase ? job.title.includes(` ${term.text} `) : job.titleWords.has(term.text);
      const inDescription = phrase ? job.description.includes(` ${term.text} `) : job.descriptionWords.has(term.text);
      if (!inTitle && !inDescription) return [];
      frequency.set(term.text, (frequency.get(term.text) ?? 0) + 1);
      return [{ term, strength: inTitle ? 3 : 1 }];
    });
    return { opportunity: job.opportunity, hits };
  });
  // Downweight ubiquitous terms; preserve incoming deadline order when scores tie.
  return matches.map(({ opportunity, hits }) => {
    const scored = hits.map(({ term, strength }) => ({
      label: term.label,
      score: term.weight * strength * Math.min(2.5, 1 + Math.log((index.length + 1) / ((frequency.get(term.text) ?? 0) + 1))),
    })).sort((a, b) => b.score - a.score);
    return { opportunity, score: scored.reduce((sum, hit) => sum + hit.score, 0), matchedTerms: scored.slice(0, 4).map(hit => hit.label) };
  }).sort((a, b) => b.score - a.score);
}
