"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { getUser, watchSession } from "./session";

export function AccountLink() {
  const [account, setAccount] = useState<string | null | undefined>(undefined);

  useEffect(() => {
    let pending: AbortController | undefined;

    async function refresh() {
      pending?.abort();
      const controller = new AbortController();
      pending = controller;
      setAccount(undefined);

      try {
        const user = await getUser(controller.signal);
        if (!controller.signal.aborted) setAccount(user?.name ?? null);
      } catch {
        // Keep the neutral label when the session cannot be confirmed.
      }
    }

    const stopWatching = watchSession(refresh);
    void refresh();
    return () => {
      stopWatching();
      pending?.abort();
    };
  }, []);

  const label = account === null ? "Log in / Sign up" : account ?? "Account";
  return (
    <nav className="account-nav" aria-label="Account">
      {typeof account === "string" && <Link href="/saved"><svg className="action-icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"><path d="M6 4h12v17l-6-4-6 4z" /></svg> Saved</Link>}
      <Link className="account-link" href="/account" title={label}><svg className="action-icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"><circle cx="12" cy="8" r="4" /><path d="M4 21v-2a8 8 0 0 1 16 0v2" /></svg><span>{label}</span></Link>
    </nav>
  );
}
