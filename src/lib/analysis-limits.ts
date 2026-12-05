const MAX_CONCURRENT_ANALYSES = 2;
const MAX_ANALYSES_PER_WINDOW = 10;
const RATE_LIMIT_WINDOW_MS = 60_000;

let activeAnalyses = 0;
let windowStartedAt = Date.now();
let analysesInWindow = 0;

export type AnalysisPermit =
  | { ok: true; release: () => void }
  | { ok: false; reason: "busy" | "rate-limited" };

export function acquireAnalysisPermit(): AnalysisPermit {
  const now = Date.now();
  if (now - windowStartedAt >= RATE_LIMIT_WINDOW_MS) {
    windowStartedAt = now;
    analysesInWindow = 0;
  }

  if (analysesInWindow >= MAX_ANALYSES_PER_WINDOW) {
    return { ok: false, reason: "rate-limited" };
  }

  if (activeAnalyses >= MAX_CONCURRENT_ANALYSES) {
    return { ok: false, reason: "busy" };
  }

  analysesInWindow += 1;
  activeAnalyses += 1;

  let released = false;
  return {
    ok: true,
    release: () => {
      if (!released) {
        activeAnalyses -= 1;
        released = true;
      }
    },
  };
}
