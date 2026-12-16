"use client";

import Link from "next/link";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import type { FormEvent } from "react";
import type {
  AvailabilityVerification,
  EmployerRetrievalStatus,
  Opportunity,
  OpportunityFilters,
} from "@/lib/types";

import { prepareCareerProfile, serializeAnalysisRequest, type ProfileDraft } from "@/lib/career-profile";
import { indexOpportunities, profileTerms, rankOpportunities } from "@/lib/profile-ranking";
import { requestAnalysis, type AnalysisOutcome } from "@/lib/request-analysis";
import { AnalysisResult, ApplicationDeadline, ApplicationPageEvidence } from "./analysis-result";
import { CareerProfileForm } from "./career-profile-form";
import { useCareerProfile } from "./use-career-profile";

function opportunityKey(opportunity: Opportunity) {
  return JSON.stringify([opportunity.sourceProvider, opportunity.companyName, opportunity.sourceId]);
}

type CardAnalysis = AnalysisOutcome | { status: "loading" };

import { httpsLink, listingKey } from "@/lib/saved-opportunities";
import { useSavedOpportunities } from "./saved/use-saved-opportunities";

import { EMPLOYERS } from "@/lib/companies";

const industries = [...new Set(EMPLOYERS.map(employer => employer.industry))].sort();

const fields = [
  ["industry", "Employer industry", industries.map(industry => [industry, industry] as const)],
  ["deadline", "Application schedule", [
    ["confirmed", "Confirmed deadline"],
    ["closing-soon", "Closing within 14 days"],
    ["priority", "Priority consideration"],
    ["conditional", "May close early"],
    ["rolling", "Rolling or open until filled"],
    ["unknown", "Deadline not published"],
  ]],
  ["location", "Location", "e.g. New York"],
  ["employmentType", "Employment type", [
    ["full-time", "Full-time"],
    ["internship", "Internship"],
    ["part-time", "Part-time"],
    ["contract", "Contract"],
    ["temporary", "Temporary"],
    ["unknown", "Not specified"],
  ]],
  ["workplaceType", "Workplace type", [
    ["on-site", "On-site"],
    ["hybrid", "Hybrid"],
    ["remote", "Remote"],
    ["unknown", "Unknown"],
  ]],
] as const satisfies readonly [
  keyof OpportunityFilters,
  string,
  string | readonly (readonly [value: string, label: string])[],
][];

type SortOrder = "deadline" | "newest" | "employer";

type Results = { updating?: boolean; employers: EmployerRetrievalStatus[]; opportunities: Opportunity[]; deadlineStats?: { confirmedUpcoming: number } };
type SearchState =
  | { status: "loading" | "error" }
  | { status: "ready"; data: Results };

export function Discovery() {
  const saved = useSavedOpportunities();
  const [sort, setSort] = useState<SortOrder>("deadline");
  const [pagination, setPagination] = useState<{ page: number; draft: ProfileDraft | null }>({ page: 1, draft: null });
  const resultsHeading = useRef<HTMLHeadingElement>(null);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [resumeOpen, setResumeOpen] = useState(false);
  const [search, setSearch] = useState({ query: "" });
  const [state, setState] = useState<SearchState>({ status: "loading" });

  const profile = useCareerProfile();
  const { draft } = profile;
  const rankingDraft = draft;
  const page = pagination.draft === rankingDraft ? pagination.page : 1;
  function setPage(next: number) { setPagination({ page: next, draft: rankingDraft }); }
  const prepared = prepareCareerProfile(draft);
  const [analysis, setAnalysis] = useState<{ key: string; state: CardAnalysis } | null>(null);
  const analysisInFlight = useRef(false);
  const [retryAt, setRetryAt] = useState<number | null>(null);

  useEffect(() => {
    if (retryAt === null) return;
    const timer = window.setTimeout(() => setRetryAt(null), Math.max(0, retryAt - Date.now()));
    return () => window.clearTimeout(timer);
  }, [retryAt]);

  async function analyze(opportunity: Opportunity) {
    if (!prepared.profile || analysisInFlight.current || retryAt !== null) return;
    const key = opportunityKey(opportunity);
    const body = serializeAnalysisRequest(opportunity, prepared.profile);
    if (!body) {
      setAnalysis({ key, state: { status: "error", message: "Your profile is too large to send. Shorten it and try again." } });
      return;
    }
    analysisInFlight.current = true;
    setAnalysis({ key, state: { status: "loading" } });
    try {
      const outcome = await requestAnalysis(opportunity, body);
      if (outcome.status === "error" && outcome.retryAfter) {
        setRetryAt(Date.now() + outcome.retryAfter * 1_000);
      }
      setAnalysis({ key, state: outcome });
    } finally {
      analysisInFlight.current = false;
    }
  }

  useEffect(() => {
    const controller = new AbortController();

    let timer: ReturnType<typeof setTimeout> | undefined;
    let received = false;
    const deadline = Date.now() + 90_000;
    async function load() {
      try {
        const response = await fetch(`/api/opportunities?${search.query}`, {
          signal: controller.signal,
          cache: "no-store",
        });
        if (!response.ok) throw new Error("Discovery request failed");
        const data: Results = await response.json();
        if (!controller.signal.aborted) {
          received = true;
          setState({ status: "ready", data });
          if (data.updating && Date.now() < deadline) timer = setTimeout(() => void load(), 3_000);
        }
      } catch {
        if (!controller.signal.aborted && !received) setState({ status: "error" });
      }
    }

    void load();
    return () => { controller.abort(); if (timer) clearTimeout(timer); };
  }, [search]);

  function searchFor(query: string) {
    setPage(1);
    setState({ status: "loading" });
    setSearch({ query });
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const params = new URLSearchParams();
    for (const [name] of fields) {
      const value = String(form.get(name) ?? "").trim();
      if (value) params.set(name, value);
    }
    searchFor(params.toString());
  }

  const results = state.status === "ready" ? state.data : null;
  const failed = results?.employers.filter((employer) => employer.status === "failed") ?? [];
  const pendingCount = results?.employers.filter(employer => employer.status === "pending").length ?? 0;
  const allFailed = failed.length > 0 && failed.length === results?.employers.length;
  const opportunities = results?.opportunities;
  const terms = useMemo(() => profileTerms(draft), [draft]);
  const index = useMemo(() => opportunities ? indexOpportunities(opportunities) : [], [opportunities]);
  const ordered = useMemo(() => {
    if (!opportunities) return [];
    const entries = terms.length ? rankOpportunities(index, terms) : opportunities.map(opportunity => ({ opportunity, score: 0, matchedTerms: [] as string[] }));
    if (sort === "newest") entries.sort((a, b) => b.score - a.score || (b.opportunity.listingCreatedAt ?? "").localeCompare(a.opportunity.listingCreatedAt ?? ""));
    if (sort === "employer") entries.sort((a, b) => b.score - a.score || a.opportunity.companyName.localeCompare(b.opportunity.companyName) || a.opportunity.title.localeCompare(b.opportunity.title));
    return entries;
  }, [opportunities, sort, terms, index]);
  const count = ordered.length;
  const pageSize = 10;
  const pageCount = Math.max(1, Math.ceil(count / pageSize));
  const currentPage = Math.min(page, pageCount);
  const start = (currentPage - 1) * pageSize;
  const visible = ordered.slice(start, start + pageSize);
  const pageNumbers = Array.from(new Set([1, currentPage - 1, currentPage, currentPage + 1, pageCount])).filter(n => n >= 1 && n <= pageCount).sort((a, b) => a - b);
  function goToPage(next: number, top: boolean) {
    setPage(next);
    resultsHeading.current?.focus({ preventScroll: true });
    // Top pagination must not push the header out of view. From the bottom, return to the page header.
    if (!top) window.scrollTo({ top: 0, behavior: "auto" });
  }
  function renderPagination(top: boolean) {
    return pageCount > 1 ? (
      <nav className={`pagination ${top ? "pagination-top" : ""}`} aria-label={top ? "Opportunity pages, top" : "Opportunity pages, bottom"}>
            {!top && <p role="status">Showing {start + 1}–{Math.min(start + pageSize, count)} of {count} opportunities</p>}
            <div className="pagination-buttons">
              <button className="secondary" disabled={currentPage === 1} onClick={() => goToPage(currentPage - 1, top)}>Previous</button>
              {pageNumbers.map((n, i) => <span className="page-item" key={n}>{i > 0 && n - pageNumbers[i - 1] > 1 && <span aria-hidden="true">…</span>}<button className={n === currentPage ? "primary" : "secondary"} aria-current={n === currentPage ? "page" : undefined} aria-label={`Page ${n}`} onClick={() => goToPage(n, top)}>{n}</button></span>)}
              <button className="secondary" disabled={currentPage === pageCount} onClick={() => goToPage(currentPage + 1, top)}>Next</button>
            </div>
          </nav>
    ) : null;
  }
  const savedKeys = new Set(saved.state.status === "ready"
    ? saved.state.data.opportunities.map(listingKey) : []);

  let status = `${count} ${count === 1 ? "opportunity" : "opportunities"} found.`;
  if (state.status === "loading") status = "Loading opportunities…";
  else if (state.status === "error") status = "Couldn’t load opportunities. Try again.";
  else if (allFailed) status = "No employer boards could be loaded. Try again.";
  else if (!count && pendingCount) status = "Loading more employer boards…";
  else if (!count) {
    status = search.query
      ? "No opportunities match these filters on the boards that loaded."
      : "The boards that loaded returned no opportunities.";
  }
  if (failed.length && !allFailed) status += " Some employer boards couldn’t be loaded.";


  return (
    <>
      <div className="intro">
        <h1>Discover where your skills belong.</h1>
        <p>Explore career opportunities across industries, discover employers directly, and understand how their work aligns with your skills and interests.</p>
        <p><button className="intro-import-link" type="button" onClick={() => {
          setProfileOpen(true);
          setResumeOpen(true);
          requestAnimationFrame(() => {
            const target = document.getElementById("resume-import-toggle");
            target?.focus({ preventScroll: true });
            target?.scrollIntoView({ block: "nearest" });
          });
        }}>Import your resume</button> to personalize your search, or explore without one.</p>
      </div>
      <div className="discovery-workspace">
      <aside className="discovery-sidebar" aria-label="Discovery controls">
      <button className="secondary mobile-control" type="button" aria-expanded={filtersOpen} aria-controls="discovery-filters" onClick={() => setFiltersOpen(!filtersOpen)}>Filters {filtersOpen ? "−" : "+"}</button>
      <div id="discovery-filters" className={`mobile-control-panel ${filtersOpen ? "is-open" : ""}`}>
      <form className="panel filters" aria-labelledby="filter-title" onSubmit={submit}
        onReset={() => { setSort("deadline"); searchFor(""); }}>
        <h2 id="filter-title">Filter opportunities</h2>
        <div className="filter-grid">
          {fields.map(([name, label, control]) => (
            <label key={name}>
              {label}
              {typeof control === "string" ? (
                <input name={name} type="text" placeholder={control} />
              ) : (
                <select name={name} defaultValue="">
                  <option value="">All</option>
                  {control.map(([value, optionLabel]) => (
                    <option key={value} value={value}>{optionLabel}</option>
                  ))}
                </select>
              )}
            </label>
          ))}
        </div>
        <label className="filter-sort">{terms.length ? "Sort equally relevant results" : "Sort opportunities"}
          <select name="sort" value={sort} onChange={event => { setSort(event.target.value as SortOrder); setPagination({ page: 1, draft: null }); }}>
            <option value="deadline">Closing soonest</option>
            <option value="newest">Recently posted</option>
            <option value="employer">Employer A–Z</option>
          </select>
        </label>
        <div className="actions">
          <button className="primary" type="submit"><svg className="action-icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"><circle cx="10.5" cy="10.5" r="6.5" /><path d="m16 16 5 5" /></svg> Search</button>
          <button className="secondary" type="reset">Clear filters</button>
        </div>
      </form>
      </div>
      <button className="secondary mobile-control" type="button" aria-expanded={profileOpen} aria-controls="discovery-profile" onClick={() => setProfileOpen(!profileOpen)}>Career profile {profileOpen ? "−" : "+"}</button>
      <div id="discovery-profile" className={`mobile-control-panel ${profileOpen ? "is-open" : ""}`}>
      <CareerProfileForm draft={draft} onChange={profile.change} error={prepared.error}
        mode={profile.mode} message={profile.message} permanent={profile.permanent}
        onRetry={profile.retry} onDelete={profile.remove} resumeOpen={resumeOpen} onResumeOpenChange={setResumeOpen} />
      </div>
      </aside>
      <section className="results" aria-labelledby="results-title">
        <p id="analysis-availability" className="analysis-status" role="status">
        {retryAt !== null && "Wait before retrying analysis. The buttons will become available automatically."}
      </p>

        <div className="results-heading">
          <div className="results-heading-copy">
            <h2 id="results-title" ref={resultsHeading} tabIndex={-1}>Opportunities</h2>
            <p className="results-status" role="status">{status}{count > 0 && pageCount > 1 ? ` Page ${currentPage} of ${pageCount}.` : ""}</p>
            {results?.updating && count > 0 && <p className="results-status" role="status">More listings or deadline details may arrive.</p>}
          </div>
          {renderPagination(true)}
        </div>
        {results && count > 0 && terms.length > 0 && !ordered[0]?.score && <p className="ranking-note" role="status">No profile terms matched these listings.</p>}
        {failed.length > 0 && (
          <details className="source-warning">
            <summary>Unavailable boards ({failed.length})</summary>
            <ul>
              {failed.map((employer) => (
                <li key={employer.boardId}>{employer.companyName} · {employer.error ?? "Retrieval failed."}</li>
              ))}
            </ul>
          </details>
        )}
        {state.status === "error" || failed.length > 0 || results?.updating ? (
          <button className="secondary" type="button" onClick={() => searchFor(search.query)}>
            Retry search
          </button>
        ) : null}
        {saved.state.status === "error" && (
          <p className="results-status">
            Saved opportunities unavailable.{" "}
            <button className="secondary" type="button" onClick={() => void saved.reload()}>Retry saved list</button>
          </p>
        )}
        <p className="analysis-status" role="status">
          {saved.state.status === "loading" && "Checking saved opportunities…"}
          {saved.message}
        </p>
        {count > 0 && (
          <ul className="cards">
            {visible.map(({ opportunity, matchedTerms }) => (
              <li key={opportunityKey(opportunity)}>
                <OpportunityCard
                  opportunity={opportunity}
                  matchedTerms={matchedTerms}
                  analysis={analysis?.key === opportunityKey(opportunity) ? analysis.state : undefined}
                  analysisDisabled={!prepared.profile || analysis?.state.status === "loading" || retryAt !== null}
                  onAnalyze={() => void analyze(opportunity)}
                  saveAction={saved.state.status === "signed-out" ? (
                    <Link href="/account"><ActionIcon name="bookmark" /> Sign in to save</Link>
                  ) : saved.state.status === "ready" ? (
                    <button className="secondary" type="button" disabled={saved.pending !== null || savedKeys.has(listingKey(opportunity))}
                      onClick={() => void saved.change(opportunity, "POST")}
                      aria-label={`${savedKeys.has(listingKey(opportunity)) ? "Saved" : "Save"} ${opportunity.title} at ${opportunity.companyName}`}>
                      <ActionIcon name="bookmark" />{saved.pending === listingKey(opportunity) ? "Saving…" : savedKeys.has(listingKey(opportunity)) ? "Saved" : "Save opportunity"}
                    </button>
                  ) : null}
                />
              </li>
            ))}
          </ul>
        )}
        {renderPagination(false)}
      </section>
      </div>
    </>
  );
}

function ActionIcon({ name }: { name: "bookmark" | "location" | "briefcase" | "building" | "shield" | "sparkles" }) {
  const paths = {
    bookmark: "M6 4h12v17l-6-4-6 4z",
    location: "M20 10c0 6-8 11-8 11S4 16 4 10a8 8 0 1 1 16 0z M12 7a3 3 0 1 0 0 6 3 3 0 0 0 0-6",
    briefcase: "M3 7h18v14H3z M8 7V3h8v4 M3 12h18",
    building: "M4 21V3h12v18 M16 9h4v12 M8 7h4 M8 11h4 M8 15h4 M2 21h20",
    shield: "M12 3l8 3v6c0 5-8 9-8 9s-8-4-8-9V6z M8 12l3 3 5-6",
    sparkles: "M12 2l2.5 7.5L22 12l-7.5 2.5L12 22l-2.5-7.5L2 12l7.5-2.5z",
  };
  return <svg aria-hidden="true" className="action-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d={paths[name]} /></svg>;
}

function OpportunityCard({ opportunity, matchedTerms, analysis, analysisDisabled, onAnalyze, saveAction }: {
  opportunity: Opportunity;
  matchedTerms: string[];
  analysis?: CardAnalysis;
  analysisDisabled: boolean;
  onAnalyze: () => void;
  saveAction: React.ReactNode;
}) {
  const [expanded, setExpanded] = useState(true);
  const panelId = useId();
  const [check, setCheck] = useState<(AvailabilityVerification & { deadlineEvidence?: Opportunity["deadlineEvidence"] }) | "checking" | "error" | null>(null);
  const listing = httpsLink(opportunity.sourceUrl);
  const application = httpsLink(opportunity.applicationUrl);
  const locations = [opportunity.location, ...(opportunity.additionalLocations ?? [])].filter(Boolean);

  async function checkApplicationPage() {
    setCheck("checking");
    const params = new URLSearchParams({
      employer: opportunity.companyName,
      sourceProvider: opportunity.sourceProvider,
      sourceId: opportunity.sourceId,
    });
    try {
      const response = await fetch(`/api/opportunities/verify?${params}`, { method: "POST" });
      if (!response.ok) throw new Error("Application page check failed");
      setCheck(await response.json());
    } catch {
      setCheck("error");
    }
  }

  let availability = application ? "Application page unchecked." : "Application link unknown.";
  if (check === "checking") availability = "Checking application page…";
  else if (check === "error") availability = "Couldn’t check the current listing. Try again.";


  return (
    <article className="panel opportunity">
      <div className="card-heading">
        <div>
          <p className="employer">{opportunity.companyName}{opportunity.industry ? ` · ${opportunity.industry}` : ""}</p>
          <h3>{opportunity.title}</h3>
        </div>
        <div className="card-tools"><span className="source">{opportunity.sourceProvider === "greenhouse" ? "Greenhouse" : opportunity.sourceProvider === "ashby" ? "Ashby" : "Lever"}</span>{saveAction}</div>
      </div>

      {matchedTerms.length > 0 && <p className="ranking-match"><strong>Matched terms:</strong> {matchedTerms.join(" · ")}</p>}
      <dl className="facts">
        <div><dt className="sr-only">Location</dt><dd><ActionIcon name="location" />{locations.join(" · ") || opportunity.country || "Unknown"}</dd></div>
        <div><dt className="sr-only">Employment type</dt><dd><ActionIcon name="briefcase" />{opportunity.employmentType ?? "Not specified"}</dd></div>
        <div><dt className="sr-only">Workplace type</dt><dd><ActionIcon name="building" />{opportunity.workplaceType ? opportunity.workplaceType.charAt(0).toUpperCase() + opportunity.workplaceType.slice(1) : "Not specified"}</dd></div>
      </dl>

      <div className="evidence">
        <div>
          <h4>Application deadline</h4>
          <ApplicationDeadline evidence={opportunity.deadlineEvidence.status === "not-detected" && check && typeof check === "object" && check.deadlineEvidence ? check.deadlineEvidence : opportunity.deadlineEvidence} />
        </div>
        <div>
          <h4>Application page</h4>
          <p role="status">
            {check && typeof check === "object" ? <ApplicationPageEvidence check={check} /> : availability}
          </p>
        </div>
      </div>

      <div className="actions card-actions">
        {listing && <a href={listing} aria-label={`View listing for ${opportunity.title} at ${opportunity.companyName}`}>View listing ↗</a>}
        {application && application !== listing && (
          <a href={application} aria-label={`Open application for ${opportunity.title} at ${opportunity.companyName}`}>Open application ↗</a>
        )}
        {!listing && !application && <span>Original link unknown.</span>}
        {application && (
          <button className="secondary" type="button" disabled={check === "checking"}
            aria-label={`Check application page for ${opportunity.title} at ${opportunity.companyName}`}
            onClick={checkApplicationPage}>
            <ActionIcon name="shield" /> Check page
          </button>
        )}
        <button className="primary analyze-button" type="button"
          aria-disabled={analysisDisabled} aria-describedby="profile-status analysis-availability"
          aria-label={`${analysis?.status === "error" ? "Retry analysis" : "Analyze relevance"} for ${opportunity.title} at ${opportunity.companyName}`}
          onClick={() => { if (!analysisDisabled) { setExpanded(true); onAnalyze(); } }}>
          <ActionIcon name="sparkles" /> {analysis?.status === "error" ? "Retry analysis" : "Analyze relevance"}
        </button>
        {analysis?.status === "success" && (
          <button className="secondary analysis-toggle" type="button"
            aria-expanded={expanded} aria-controls={panelId} onClick={() => setExpanded(!expanded)}>
            {expanded ? "Hide analysis" : "Show analysis"}
          </button>
        )}
        <p className="analysis-status" role="status">
          {analysis?.status === "loading" && "Analyzing this listing…"}
          {analysis?.status === "error" && analysis.message}
          {analysis?.status === "success" && "Analysis ready."}
        </p>
      </div>
      {analysis?.status === "success" && (
        <div id={panelId} hidden={!expanded} className="analysis-disclosure">
          <AnalysisResult result={analysis.result} />
        </div>
      )}
    </article>
  );
}
