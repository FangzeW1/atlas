import type Database from "better-sqlite3";
import type { createAuth } from "./auth/config";
import { analysisRequestLimits as limits, type ProfileDraft } from "./career-profile";
import { privateJson } from "./saved-opportunities-http";

type ProfileRecord = { draft_json: string; updated_at: string };
type ProfileBody = { expectedUserId?: unknown; version?: unknown; draft?: unknown };

export function validProfileDraft(value: unknown): value is ProfileDraft {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const draft = value as Partial<Record<keyof ProfileDraft, unknown>>;
  if (typeof draft.careerInterests !== "string" || draft.careerInterests.length > limits.careerInterests ||
    typeof draft.skills !== "string" || draft.skills.length > limits.skillCount * (limits.skillLength + 2) ||
    typeof draft.experience !== "string" || draft.experience.length > limits.experience ||
    typeof draft.education !== "string" || draft.education.length > limits.education) return false;
  const skills = draft.skills.split(",").map((skill) => skill.trim()).filter(Boolean);
  return skills.length <= limits.skillCount && skills.every((skill) => skill.length <= limits.skillLength);
}

async function readProfileBody(request: Request): Promise<ProfileBody | null> {
  if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") return null;
  const reader = request.body?.getReader();
  if (!reader) return null;
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let text = "";
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 32_000) {
        await reader.cancel();
        return null;
      }
      text += decoder.decode(value, { stream: true });
    }
    const body: unknown = JSON.parse(text + decoder.decode());
    return body && typeof body === "object" && !Array.isArray(body) ? body as ProfileBody : null;
  } catch {
    return null;
  } finally {
    reader.releaseLock();
  }
}

export function createCareerProfileHandler(database: Database.Database, auth: ReturnType<typeof createAuth>, origin: string) {
  const select = database.prepare<[string], ProfileRecord>("SELECT draft_json, updated_at FROM career_profile WHERE user_id = ?");
  const sessionExists = database.prepare("SELECT 1 FROM session WHERE id = ? AND userId = ?");
  const put = database.prepare(`INSERT INTO career_profile (user_id, draft_json, updated_at) VALUES (?, ?, ?)
    ON CONFLICT(user_id) DO UPDATE SET draft_json = excluded.draft_json, updated_at = excluded.updated_at`);
  const remove = database.prepare("DELETE FROM career_profile WHERE user_id = ?");
  function snapshot(id: string) {
    const record = select.get(id);
    return { userId: id, draft: record ? JSON.parse(record.draft_json) as ProfileDraft : null, version: record?.updated_at ?? null };
  }
  const update = database.transaction((id: string, sessionId: string, body: ProfileBody, method: string) => {
    if (!sessionExists.get(sessionId, id)) return privateJson({ error: "account_changed" }, 409);
    if (body.version !== (select.get(id)?.updated_at ?? null)) return privateJson({ error: "profile_conflict" }, 409);
    if (method === "DELETE") remove.run(id);
    else {
      const draft = body.draft as ProfileDraft;
      put.run(id, JSON.stringify({
        careerInterests: draft.careerInterests, skills: draft.skills,
        experience: draft.experience, education: draft.education,
      }), crypto.randomUUID());
    }
    return privateJson(snapshot(id));
  });
  return async (request: Request) => {
    const write = request.method === "PUT" || request.method === "DELETE";
    if (!write && request.method !== "GET") return privateJson({ error: "invalid_method" }, 405);
    try {
      if (write && request.headers.get("origin") !== origin) return privateJson({ error: "invalid_origin" }, 403);
      const headers = new Headers();
      const cookie = request.headers.get("cookie");
      if (cookie) headers.set("cookie", cookie);
      const session = await auth.api.getSession({ headers });
      if (!session) return privateJson({ error: "sign_in_required" }, 403);
      const id = session.user.id;
      if (!write) return privateJson(snapshot(id));
      const body = await readProfileBody(request);
      if (!body) return privateJson({ error: "invalid_request" }, 400);
      if (body.expectedUserId !== id) return privateJson({ error: "account_changed" }, 409);
      if (typeof body.version !== "string" && body.version !== null) return privateJson({ error: "invalid_request" }, 400);
      if (request.method === "PUT" && !validProfileDraft(body.draft)) {
        return privateJson({ error: "invalid_profile" }, 400);
      }
      const current = await auth.api.getSession({ headers });
      if (request.signal.aborted || current?.user.id !== id || current.session.id !== session.session.id) {
        return privateJson({ error: "account_changed" }, 409);
      }
      return update.immediate(id, session.session.id, body, request.method);
    } catch {
      return privateJson({ error: "profile_unavailable" }, 503);
    }
  };
}
