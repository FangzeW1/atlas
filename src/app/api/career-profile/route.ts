import { connection } from "next/server";
import { getAccountServices } from "@/lib/auth/server";
import { privateJson } from "@/lib/saved-opportunities-http";
import { analysisRequestLimits as limits } from "@/lib/career-profile";

async function handle(request: Request) {
  await connection();
  try {
    const { database, auth, origin } = getAccountServices();
    const write = request.method !== "GET";
    if (write && request.headers.get("origin") !== origin) return privateJson({ error: "invalid_origin" }, 403);
    const headers = new Headers();
    const cookie = request.headers.get("cookie");
    if (cookie) headers.set("cookie", cookie);
    const session = await auth.api.getSession({ headers });
    if (!session) return privateJson({ error: "sign_in_required" }, 403);
    const id = session.user.id;
    const read = () => database.prepare("SELECT draft_json, updated_at FROM career_profile WHERE user_id = ?").get(id) as {draft_json: string; updated_at: string} | undefined;
    const result = () => {
      const row = read();
      return { userId: id, draft: row ? JSON.parse(row.draft_json) : null, version: row?.updated_at ?? null };
    };
    if (!write) return privateJson(result());
    if (request.headers.get("content-type")?.split(";")[0] !== "application/json") return privateJson({error:"invalid_request"},400);
    const reader = request.body?.getReader();
    if (!reader) return privateJson({error:"invalid_request"},400);
    let size = 0, raw = "";
    const decoder = new TextDecoder("utf-8", {fatal:true});
    try {
      while (true) {
        const {done,value} = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > 32000) { await reader.cancel(); return privateJson({error:"request_too_large"},413); }
        raw += decoder.decode(value,{stream:true});
      }
      raw += decoder.decode();
    } finally { reader.releaseLock(); }
    let body;
    try { body = JSON.parse(raw); } catch { return privateJson({error:"invalid_request"},400); }
    if (!body || body.expectedUserId !== id) return privateJson({error:"account_changed"},409);
    const draft = body.draft;
    if (request.method === "PUT" && (!draft || typeof draft.careerInterests !== "string" || draft.careerInterests.length > limits.careerInterests ||
      typeof draft.skills !== "string" || draft.skills.length > limits.skillCount * (limits.skillLength + 2) ||
      typeof draft.experience !== "string" || draft.experience.length > limits.experience ||
      typeof draft.education !== "string" || draft.education.length > limits.education)) return privateJson({error:"invalid_profile"},400);
    const current = await auth.api.getSession({headers});
    if (request.signal.aborted || current?.session.id !== session.session.id) return privateJson({error:"account_changed"},409);
    return database.transaction(() => {
      if (!database.prepare("SELECT 1 FROM session WHERE id = ? AND userId = ?").get(session.session.id,id)) return privateJson({error:"account_changed"},409);
      if (body.version !== (read()?.updated_at ?? null)) return privateJson({error:"profile_conflict"},409);
      if (request.method === "DELETE") database.prepare("DELETE FROM career_profile WHERE user_id = ?").run(id);
      else database.prepare("INSERT INTO career_profile (user_id,draft_json,updated_at) VALUES (?,?,?) ON CONFLICT(user_id) DO UPDATE SET draft_json=excluded.draft_json,updated_at=excluded.updated_at").run(id,JSON.stringify({careerInterests:draft.careerInterests,skills:draft.skills,experience:draft.experience,education:draft.education}),crypto.randomUUID());
      return privateJson(result());
    }).immediate();
  } catch { return privateJson({error:"profile_unavailable"},503); }
}
export { handle as GET, handle as PUT, handle as DELETE };
