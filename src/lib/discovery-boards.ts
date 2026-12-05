import type { Employer } from "./companies";
import { retrieveLeverOpportunities } from "./lever";

const BOARD_TTL_MS = 5 * 60 * 1000;
type BoardResult = Awaited<ReturnType<typeof retrieveLeverOpportunities>>;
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
  const retrieval = retrieveLeverOpportunities(employer);
  inFlight.set(key, retrieval);

  try {
    const result = await retrieval;
    if (result.ok) {
      snapshots.set(key, { result, expiresAt: Date.now() + BOARD_TTL_MS });
    }
    return result;
  } finally {
    inFlight.delete(key);
  }
}
