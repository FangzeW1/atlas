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
      {typeof account === "string" && <Link href="/saved">Saved</Link>}
      <Link className="account-link" href="/account" title={label}>{label}</Link>
    </nav>
  );
}
