import type { createAuth } from "./config";
import { accountLimits } from "./policy";

const noStore = { "Cache-Control": "private, no-store" };
const maxBodyBytes = 4_096;
const windowMs = 60_000;

function errorResponse(status: number, retryAfter?: number, error = "account_request_failed") {
  const headers = new Headers(noStore);
  if (retryAfter !== undefined) headers.set("Retry-After", String(retryAfter));
  return Response.json({ error }, { status, headers });
}

export async function readBody(request: Request) {
  if (request.headers.get("Content-Type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
    return null;
  }
  const reader = request.body?.getReader();
  if (!reader) return null;
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let text = "";
  let length = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > maxBodyBytes) {
        await reader.cancel();
        return null;
      }
      text += decoder.decode(value, { stream: true });
    }
    const value: unknown = JSON.parse(text + decoder.decode());
    return value && typeof value === "object" && !Array.isArray(value)
      ? value as Record<string, unknown> : null;
  } catch {
    return null;
  } finally {
    reader.releaseLock();
  }
}

function accountBody(path: string, body: Record<string, unknown>) {
  if (path === "/sign-out") return {};
  const name = typeof body.name === "string" ? body.name.trim() : "";
  if (path !== "/sign-in/email" && (!name || name.length > accountLimits.name)) return null;
  if (path === "/update-user") return { name };

  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  const password = typeof body.password === "string" ? body.password : "";
  if (!email || email.length > accountLimits.email ||
    password.length < accountLimits.minPassword || password.length > accountLimits.maxPassword) return null;
  return path === "/sign-up/email" ? { name, email, password } : { email, password };
}

export function createAccountHandler(auth: ReturnType<typeof createAuth>, origin: string) {
  let windowEnds = 0;
  let attempts = 0;
  let hashing = 0;

  return async (request: Request) => {
    const path = new URL(request.url).pathname.slice("/api/auth".length);
    const credentialRequest = path === "/sign-in/email" || path === "/sign-up/email";
    const sessionRequest = request.method === "GET" && path === "/get-session";
    const mutation = request.method === "POST" &&
      (credentialRequest || path === "/sign-out" || path === "/update-user");
    if (!sessionRequest && !mutation) return errorResponse(404);
    if (mutation && request.headers.get("Origin") !== origin) return errorResponse(403);

    let body: ReturnType<typeof accountBody> = null;
    let expectedUserId: unknown;
    if (mutation) {
      const raw = await readBody(request);
      body = raw && accountBody(path, raw);
      if (path === "/update-user") expectedUserId = raw?.expectedUserId;
      if (!body) return errorResponse(400);
    }

    if (credentialRequest) {
      const now = Date.now();
      if (now >= windowEnds) {
        windowEnds = now + windowMs;
        attempts = 0;
      }
      if (attempts >= 20) return errorResponse(429, Math.ceil((windowEnds - now) / 1_000));
      if (hashing >= 2) return errorResponse(429, 3);
      attempts++;
      hashing++;
    }

    try {
      const headers = new Headers();
      for (const name of ["cookie", "origin", "sec-fetch-site", "sec-fetch-mode", "sec-fetch-dest"]) {
        const value = request.headers.get(name);
        if (value) headers.set(name, value);
      }
      if (path === "/sign-in/email" && headers.has("cookie") && await auth.api.getSession({ headers })) {
        return errorResponse(409);
      }
      if (path === "/update-user") {
        const session = await auth.api.getSession({ headers });
        if (!session) return errorResponse(403, undefined, "sign_in_required");
        if (session.user.id !== expectedUserId) return errorResponse(409);
      }
      if (body) headers.set("Content-Type", "application/json");
      const response = await auth.handler(new Request(`${origin}/api/auth${path}`, {
        method: request.method, headers, body: body ? JSON.stringify(body) : undefined,
      }));
      // Leave HTTP Basic Auth challenges to the reviewer proxy.
      if (response.status === 401) {
        const needsSession = path === "/update-user" || path === "/sign-out";
        return errorResponse(403, undefined, needsSession ? "sign_in_required" : "account_request_failed");
      }
      if (!response.ok) return errorResponse(response.status);

      const outgoing = new Headers(noStore);
      for (const cookie of response.headers.getSetCookie()) outgoing.append("Set-Cookie", cookie);
      if (sessionRequest) {
        const session = await response.json();
        return Response.json(session ? {
          id: session.user.id, name: session.user.name, email: session.user.email,
        } : null, { headers: outgoing });
      }
      return new Response(null, { status: 204, headers: outgoing });
    } catch {
      return errorResponse(503);
    } finally {
      if (credentialRequest) hashing--;
    }
  };
}
