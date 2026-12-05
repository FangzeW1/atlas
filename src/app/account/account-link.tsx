"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { getUser, watchSession } from "./session";

export function AccountLink() {
  const [label, setLabel] = useState("Account");

  useEffect(() => {
    let pending: AbortController | undefined;

    async function refresh() {
      pending?.abort();
      const controller = new AbortController();
      pending = controller;
      setLabel("Account");

      try {
        const user = await getUser(controller.signal);
        if (!controller.signal.aborted) setLabel(user ? user.name : "Log in / Sign up");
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

  return <Link className="account-link" href="/account" title={label}>{label}</Link>;
}
