import type { Employer } from "./companies";
import { enrichGreenhouseDeadlines } from "./greenhouse";
import { retrieveProviderOpportunities, type BoardResult } from "./providers";

const BOARD_TTL_MS = 5 * 60 * 1000;
type SuccessfulBoard = Extract<BoardResult, { ok: true }>;
const snapshots = new Map<string, { result: SuccessfulBoard; expiresAt: number }>();
const inFlight = new Map<string, Promise<BoardResult>>();
const enrichment = new Map<string, Promise<SuccessfulBoard>>();

function keyFor(employer: Employer) { return `${employer.provider}:${employer.boardId}`; }

export function isDiscoveryBoardUpdating(employer: Employer) {
  const key = keyFor(employer);
  return inFlight.has(key) || enrichment.has(key);
}

// Fast discovery serves the public board immediately; optional per-job deadline
// lookups continue in the background and update the same short-lived snapshot.
export async function retrieveDiscoveryBoard(employer: Employer, fast = false): Promise<BoardResult> {
  const key = keyFor(employer);
  const snapshot = snapshots.get(key);
  if (snapshot && snapshot.expiresAt > Date.now()) {
    return !fast && enrichment.has(key) ? enrichment.get(key)! : snapshot.result;
  }

  let pending = inFlight.get(key);
  if (!pending) {
    snapshots.delete(key);
    pending = (async () => {
      const result = await retrieveProviderOpportunities(employer);
      if (result.ok) {
        const record = { result, expiresAt: Date.now() + BOARD_TTL_MS };
        snapshots.set(key, record);
        if (employer.provider === "greenhouse" && !enrichment.has(key)) {
          const task = enrichGreenhouseDeadlines(employer, result.opportunities, (sourceId, deadlineEvidence) => {
            if (snapshots.get(key) === record) record.result = { ok: true, opportunities: record.result.opportunities.map(job => job.sourceId === sourceId ? { ...job, deadlineEvidence } : job) };
          })
            .then(opportunities => {
              const enhanced: SuccessfulBoard = { ok: true, opportunities };
              if (snapshots.get(key) === record) record.result = enhanced;
              return enhanced;
            }).catch(() => result).finally(() => { enrichment.delete(key); });
          enrichment.set(key, task);
        }
      }
      return result;
    })().finally(() => { inFlight.delete(key); });
    inFlight.set(key, pending);
  }
  const result = await pending;
  return !fast && result.ok && enrichment.has(key) ? enrichment.get(key)! : snapshots.get(key)?.result ?? result;
}
