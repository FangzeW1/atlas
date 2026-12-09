"use client";

import Link from "next/link";
import { httpsLink, listingKey } from "@/lib/saved-opportunities";
import { useSavedOpportunities } from "./use-saved-opportunities";

export function SavedList() {
  const { state, pending, message, reload, change } = useSavedOpportunities();
  return (
    <>
      <div role="status" className="results-status">
        {state.status === "loading" && "Loading saved opportunities…"}
        {state.status === "signed-out" && "Sign in to see your saved opportunities."}
        {state.status === "error" && "Couldn’t load saved opportunities."}
        {message && <p>{message}</p>}
        {state.status === "ready" && state.data.opportunities.length === 0 && <p>You haven’t saved any opportunities yet.</p>}
      </div>
      {state.status === "signed-out" && <Link href="/account">Log in / Sign up</Link>}
      {state.status === "error" && <button className="secondary" type="button" onClick={() => void reload()}>Retry</button>}
      {state.status === "ready" && state.data.opportunities.length === 0 && <Link href="/">Explore opportunities</Link>}
      {state.status === "ready" && state.data.opportunities.length > 0 && (
        <ul className="cards">
          {state.data.opportunities.map((item) => {
            const listing = httpsLink(item.sourceUrl);
            const application = httpsLink(item.applicationUrl);
            const removing = pending === listingKey(item);
            return (
              <li key={listingKey(item)}>
                <article className="panel opportunity">
                  <div className="card-heading">
                    <div>
                      <p className="employer">{item.employer}</p>
                      <h2>{item.title}</h2>
                    </div>
                    <span className="source">{item.sourceProvider === "greenhouse" ? "Greenhouse" : item.sourceProvider === "ashby" ? "Ashby" : "Lever"}</span>
                  </div>
                  <p>{item.location ?? "Location unknown"}</p>
                  <p className="muted">Saved <time dateTime={item.savedAt}>{new Date(item.savedAt).toLocaleDateString()}</time></p>
                  <div className="actions card-actions">
                    {listing && <a href={listing}>View listing <span className="sr-only">for {item.title}</span></a>}
                    {application && application !== listing && <a href={application}>Open application <span className="sr-only">for {item.title}</span></a>}
                    {!listing && !application && <span>Original link unknown.</span>}
                    <button className="secondary" type="button" disabled={pending !== null}
                      aria-label={`${removing ? "Removing" : "Remove"} ${item.title} from saved opportunities`}
                      onClick={() => void change(item, "DELETE")}>
                      {removing ? "Removing…" : "Remove"}
                    </button>
                  </div>
                </article>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
