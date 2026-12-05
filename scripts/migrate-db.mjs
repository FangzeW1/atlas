import { mkdirSync, readdirSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import Database from "better-sqlite3";

if (!process.env.DATABASE_PATH || process.env.DATABASE_PATH === ":memory:") {
  throw new Error("Set DATABASE_PATH to a persistent SQLite file before migrating.");
}

const path = resolve(process.env.DATABASE_PATH);
const directory = new URL("../db/migrations/", import.meta.url);
mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
process.umask(0o077);
const database = new Database(path);
try {
  database.pragma("foreign_keys = ON");
  database.transaction(() => {
    database.exec("CREATE TABLE IF NOT EXISTS atlas_migrations (name TEXT PRIMARY KEY NOT NULL)");
    const applied = database.prepare("SELECT 1 FROM atlas_migrations WHERE name = ?");
    const record = database.prepare("INSERT INTO atlas_migrations (name) VALUES (?)");
    for (const name of readdirSync(directory).filter((entry) => /^\d+-.+\.sql$/.test(entry)).sort()) {
      if (applied.get(name)) continue;
      database.exec(readFileSync(new URL(name, directory), "utf8"));
      record.run(name);
      console.log(`Applied ${name}`);
    }
  }).immediate();
} finally {
  database.close();
}
