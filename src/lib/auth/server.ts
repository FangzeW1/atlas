import "server-only";

import Database from "better-sqlite3";
import { createAuth } from "./config";
import { createAccountHandler } from "./http";

function initializeAccountServices() {
  const secret = process.env.BETTER_AUTH_SECRET;
  const origin = process.env.BETTER_AUTH_URL;
  const path = process.env.DATABASE_PATH;
  if (!path || !secret || secret.length < 32 || !origin) throw new Error("Missing auth configuration");
  const url = new URL(origin);
  if (url.origin !== origin || (url.protocol !== "http:" && url.protocol !== "https:")) {
    throw new Error("Invalid auth origin");
  }
  if (url.protocol === "http:" && !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)) {
    throw new Error("HTTPS required outside loopback");
  }
  const database = new Database(path, { fileMustExist: true, timeout: 1_000 });
  database.pragma("foreign_keys = ON");
  const auth = createAuth(database, origin, secret);
  return { database, auth, origin, handleAccount: createAccountHandler(auth, origin) };
}

let services: ReturnType<typeof initializeAccountServices> | undefined;

export function getAccountServices() {
  services ??= initializeAccountServices();
  return services;
}

export function handleAccountRequest(request: Request) {
  try {
    return getAccountServices().handleAccount(request);
  } catch {
    return Response.json({ error: "account_unavailable" }, {
      status: 503, headers: { "Cache-Control": "private, no-store" },
    });
  }
}
