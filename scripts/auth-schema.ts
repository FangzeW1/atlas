import Database from "better-sqlite3";
import { createAuth } from "../src/lib/auth/config";

// Schema generation uses an in-memory database and never loads deployment secrets.
export const auth = createAuth(
  new Database(":memory:"),
  "http://localhost:3000",
  "atlas-schema-generation-placeholder-only",
);
