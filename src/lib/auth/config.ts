import { betterAuth } from "better-auth";
import type Database from "better-sqlite3";
import { accountLimits } from "./policy";

export function createAuth(database: Database.Database, origin: string, secret: string) {
  return betterAuth({
    database,
    baseURL: origin,
    secret,
    trustedOrigins: [origin],
    emailAndPassword: {
      enabled: true,
      autoSignIn: false,
      minPasswordLength: accountLimits.minPassword,
      maxPasswordLength: accountLimits.maxPassword,
    },
    session: {
      expiresIn: 7 * 24 * 60 * 60,
      disableSessionRefresh: true,
      cookieCache: { enabled: false },
    },
    advanced: {
      useSecureCookies: origin.startsWith("https:"),
      ipAddress: { ipAddressHeaders: [] },
      defaultCookieAttributes: { httpOnly: true, sameSite: "lax" },
    },
    // ATLAS limits requests before forwarding them to the handler.
    rateLimit: { enabled: false },
  });
}
