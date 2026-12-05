export type User = { id: string; email: string; name: string };

const sessionEvent = "atlas:account-session";

export async function getUser(signal?: AbortSignal): Promise<User | null> {
  const response = await fetch("/api/auth/get-session", { cache: "no-store", signal });
  if (!response.ok) throw new Error("Session unavailable");
  return response.json();
}

export async function isSignInRequired(response: Response): Promise<boolean> {
  if (response.status !== 403) return false;
  const body = await response.json().catch(() => null);
  return body?.error === "sign_in_required";
}

export function watchSession(refresh: () => void) {
  const channel = typeof BroadcastChannel !== "undefined" ? new BroadcastChannel(sessionEvent) : null;
  channel?.addEventListener("message", refresh);
  window.addEventListener(sessionEvent, refresh);
  window.addEventListener("focus", refresh);
  window.addEventListener("pageshow", refresh);

  return () => {
    channel?.close();
    window.removeEventListener(sessionEvent, refresh);
    window.removeEventListener("focus", refresh);
    window.removeEventListener("pageshow", refresh);
  };
}

export function notifySessionChange() {
  // Other tabs re-read their session. The message carries no account information.
  window.dispatchEvent(new Event(sessionEvent));
  if (typeof BroadcastChannel !== "undefined") {
    const channel = new BroadcastChannel(sessionEvent);
    channel.postMessage(null);
    channel.close();
  }
}

export async function withSessionLock<T>(operation: () => Promise<T>): Promise<T> {
  // A second tab must send its request after the first response updates the session cookie.
  return navigator.locks
    ? await navigator.locks.request(sessionEvent, operation)
    : operation();
}
