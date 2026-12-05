"use client";

import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import type {
  AvailabilityVerification,
  EmployerRetrievalStatus,
  Opportunity,
  OpportunityFilters,
} from "@/lib/types";

const fields = [
  ["careerKeyword", "Career keyword", "e.g. IT support"],
  ["location", "Location", "e.g. New York"],
  ["employmentType", "Employment type", [
    ["full-time", "Full-time"],
    ["internship", "Internship"],
  ]],
  ["workplaceType", "Workplace type", [
    ["on-site", "On-site"],
    ["hybrid", "Hybrid"],
    ["remote", "Remote"],
  ]],
] as const satisfies readonly [
  keyof OpportunityFilters,
  string,
  string | readonly (readonly [value: string, label: string])[],
][];

type Results = { employers: EmployerRetrievalStatus[]; opportunities: Opportunity[] };
type SearchState =
  | { status: "loading" | "error" }
  | { status: "ready"; data: Results };

export function Discovery() {
  const [search, setSearch] = useState({ query: "" });
  const [state, setState] = useState<SearchState>({ status: "loading" });

  useEffect(() => {
    const controller = new AbortController();

    async function load() {
      try {
        const response = await fetch(`/api/opportunities?${search.query}`, {
          signal: controller.signal,
          cache: "no-store",
        });
        if (!response.ok) throw new Error("Discovery request failed");
        const data: Results = await response.json();
        if (!controller.signal.aborted) setState({ status: "ready", data });
      } catch {
        if (!controller.signal.aborted) setState({ status: "error" });
      }
    }

    void load();
    return () => controller.abort();
  }, [search]);

  function searchFor(query: string) {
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
  const allFailed = failed.length > 0 && failed.length === results?.employers.length;
  const count = results?.opportunities.length ?? 0;

  let status = `${count} ${count === 1 ? "opportunity" : "opportunities"} found.`;
  if (state.status === "loading") status = "Loading opportunities…";
  else if (state.status === "error") status = "Couldn’t load opportunities. Try again.";
  else if (allFailed) status = "No employer boards could be loaded. Try again.";
  else if (!count) {
    status = search.query
      ? "No opportunities match these filters on the boards that loaded."
      : "The boards that loaded returned no opportunities.";
  }
  if (failed.length && !allFailed) status += " Some employer boards couldn’t be loaded.";

  return (
    <>
      <form className="panel filters" aria-labelledby="filter-title" onSubmit={submit}
        onReset={() => searchFor("")}>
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
        <div className="actions">
          <button className="primary" type="submit">Search</button>
          <button className="secondary" type="reset">Clear filters</button>
        </div>
      </form>

      <section className="results" aria-labelledby="results-title">
        <h2 id="results-title">Opportunities</h2>
        <p className="results-status" role="status">{status}</p>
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
        {state.status === "error" || failed.length > 0 ? (
          <button className="secondary" type="button" onClick={() => searchFor(search.query)}>
            Retry search
          </button>
        ) : null}
        {count > 0 && (
          <ul className="cards">
            {results?.opportunities.map((opportunity) => (
              <li key={JSON.stringify([opportunity.sourceProvider, opportunity.companyName, opportunity.sourceId])}>
                <OpportunityCard opportunity={opportunity} />
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}

function httpsLink(value: string | null) {
  if (!value) return null;
  try {
    return new URL(value).protocol === "https:" ? value : null;
  } catch {
    return null;
  }
}

const checkMessages = {
  reachable: "Application page reachable at time of check.",
  unavailable: "Application page returned a missing or removed response.",
  inconclusive: "Application page availability could not be determined.",
};

function OpportunityCard({ opportunity }: { opportunity: Opportunity }) {
  const [check, setCheck] = useState<AvailabilityVerification | "checking" | "error" | null>(null);
  const listing = httpsLink(opportunity.sourceUrl);
  const application = httpsLink(opportunity.applicationUrl);
  const locations = [opportunity.location, ...(opportunity.additionalLocations ?? [])].filter(Boolean);
  const deadline = opportunity.deadlineEvidence;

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
  else if (check) availability = checkMessages[check.status];

  return (
    <article className="panel opportunity">
      <div className="card-heading">
        <div>
          <p className="employer">{opportunity.companyName}</p>
          <h3>{opportunity.title}</h3>
        </div>
        <span className="source">Lever</span>
      </div>

      <dl className="facts">
        <div><dt>Location</dt><dd>{locations.join(" · ") || opportunity.country || "Unknown"}</dd></div>
        <div><dt>Employment type</dt><dd>{opportunity.employmentType ?? "Unknown"}</dd></div>
        <div><dt>Workplace type</dt><dd>{opportunity.workplaceType ?? "Unknown"}</dd></div>
      </dl>

      <div className="evidence">
        <div>
          <h4>Application deadline</h4>
          {deadline.status === "explicit" ? (
            <blockquote>{deadline.supportingText}</blockquote>
          ) : (
            <p>Unknown · No explicit deadline detected in the listing.</p>
          )}
        </div>
        <div>
          <h4>Application page</h4>
          <p role="status">
            {availability}
            {check && typeof check === "object" && (
              <> Checked <time dateTime={check.checkedAt}>{new Date(check.checkedAt).toLocaleString()}</time>.</>
            )}
          </p>
          <p className="muted">Hiring status is unknown.</p>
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
            Check application page
          </button>
        )}
      </div>
    </article>
  );
}
