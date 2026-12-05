"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { getUser, isSignInRequired, watchSession } from "../account/session";
import { listingKey, type ListingIdentity, type SavedOpportunity } from "@/lib/saved-opportunities";

type SavedList = { userId: string; opportunities: SavedOpportunity[] };
type SavedState =
  | { status: "loading" | "signed-out" | "error" }
  | { status: "ready"; data: SavedList };

export function useSavedOpportunities() {
  const [state, setState] = useState<SavedState>({ status: "loading" });
  const [pending, setPending] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const current = useRef<SavedList | null>(null);
  const loading = useRef<AbortController | null>(null);
  const writing = useRef<AbortController | null>(null);

  const reload = useCallback(async () => {
    loading.current?.abort();
    writing.current?.abort();
    writing.current = null;
    current.current = null;
    setPending(null);
    setMessage("");
    setState({ status: "loading" });
    const request = new AbortController();
    loading.current = request;

    try {
      const user = await getUser(request.signal);
      if (request.signal.aborted) return;
      if (!user) {
        setState({ status: "signed-out" });
        return;
      }

      const response = await fetch("/api/saved-opportunities", {
        cache: "no-store", signal: request.signal,
      });
      if (request.signal.aborted) return;
      const signInRequired = await isSignInRequired(response);
      if (request.signal.aborted) return;
      if (signInRequired) {
        setState({ status: "signed-out" });
        return;
      }
      if (!response.ok) throw new Error("Saved list unavailable");
      const data: SavedList = await response.json();
      if (request.signal.aborted) return;
      if (data.userId !== user.id) throw new Error("Account changed while loading saved opportunities");
      current.current = data;
      setState({ status: "ready", data });
    } catch {
      if (!request.signal.aborted) setState({ status: "error" });
    }
  }, []);

  useEffect(() => {
    let active = true;
    const stop = watchSession(() => void reload());
    queueMicrotask(() => { if (active) void reload(); });
    return () => {
      active = false;
      stop();
      loading.current?.abort();
      writing.current?.abort();
    };
  }, [reload]);

  async function change(listing: ListingIdentity, method: "POST" | "DELETE") {
    if (state.status !== "ready" || current.current !== state.data || writing.current) return;
    const data = state.data;
    const key = listingKey(listing);
    const request = new AbortController();
    writing.current = request;
    setPending(key);
    setMessage("");

    try {
      const response = await fetch("/api/saved-opportunities", {
        method, cache: "no-store", signal: request.signal,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          expectedUserId: data.userId, sourceProvider: listing.sourceProvider,
          boardId: listing.boardId, sourceId: listing.sourceId,
        }),
      });
      if (request.signal.aborted) return;
      if (response.status === 409 || await isSignInRequired(response)) {
        if (!request.signal.aborted) void reload();
        return;
      }
      if (response.status === 404 && method === "POST") {
        setMessage("This listing is no longer on the employer board.");
        return;
      }
      if (response.status === 502) {
        setMessage("The employer board is unavailable. Try saving again shortly.");
        return;
      }
      if (!response.ok) throw new Error("Saved list update failed");

      const saved: SavedOpportunity | null = method === "POST" ? await response.json() : null;
      if (request.signal.aborted) return;
      const opportunities = data.opportunities.filter((item) => listingKey(item) !== key);
      const next = { ...data, opportunities: saved ? [saved, ...opportunities] : opportunities };
      current.current = next;
      setState({ status: "ready", data: next });
      setMessage(saved ? "Opportunity saved." : "Opportunity removed.");
    } catch {
      if (!request.signal.aborted) setMessage("Couldn’t update saved opportunities. Try again.");
    } finally {
      if (writing.current === request) {
        writing.current = null;
        setPending(null);
      }
    }
  }

  return { state, pending, message, reload, change };
}
