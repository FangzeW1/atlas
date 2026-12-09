import type { Employer } from "./companies";
import { enrichGreenhouseDeadlines } from "./greenhouse";
import { retrieveProviderOpportunities, type BoardResult } from "./providers";

const BOARD_TTL_MS = 5 * 60 * 1000;
type SuccessfulBoard = Extract<BoardResult, { ok: true }>;

const snapshots = new Map<string, { result: SuccessfulBoard; expiresAt: number }>();
const inFlight = new Map<string, Promise<BoardResult>>();

export async function retrieveDiscoveryBoard(employer: Employer): Promise<BoardResult> {
  const key = `${employer.provider}:${employer.boardId}`;
  const snapshot = snapshots.get(key);
  if (snapshot && snapshot.expiresAt > Date.now()) {
    return snapshot.result;
  }

  const pending = inFlight.get(key);
  if (pending) return pending;

  snapshots.delete(key);
  const retrieval = retrieveProviderOpportunities(employer);
  inFlight.set(key, retrieval);

  try {
    const result = await retrieval;
    if (result.ok) {
      const enhanced = employer.provider === "greenhouse"
        ? { ok: true as const, opportunities: await enrichGreenhouseDeadlines(employer, result.opportunities) }
        : result;
      snapshots.set(key, { result: enhanced, expiresAt: Date.now() + BOARD_TTL_MS });
      return enhanced;
    }
    return result;
  } finally {
    inFlight.delete(key);
  }
}
