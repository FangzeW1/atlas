import type Database from "better-sqlite3";
import type { createAuth } from "./auth/config";
import { readBody } from "./auth/http";
import { EMPLOYERS } from "./companies";
import { retrieveDiscoveryBoard } from "./discovery-boards";
import { httpsLink, type SavedOpportunity } from "./saved-opportunities";

const privateHeaders = { "Cache-Control": "private, no-store" };

export function privateJson(body: unknown, status = 200) {
  return Response.json(body, { status, headers: privateHeaders });
}

export function createSavedOpportunitiesHandler(
  database: Database.Database,
  auth: ReturnType<typeof createAuth>,
  origin: string,
  retrieveBoard = retrieveDiscoveryBoard,
) {
  const columns = `source_provider AS sourceProvider, board_id AS boardId, source_id AS sourceId,
    title, employer, location, source_url AS sourceUrl, application_url AS applicationUrl, saved_at AS savedAt`;
  const identity = "user_id = ? AND source_provider = ? AND board_id = ? AND source_id = ?";
  const list = database.prepare<[string], SavedOpportunity>(
    `SELECT ${columns} FROM saved_opportunity WHERE user_id = ? ORDER BY saved_at DESC, board_id, source_id`,
  );
  const find = database.prepare<unknown[], SavedOpportunity>(
    `SELECT ${columns} FROM saved_opportunity WHERE ${identity}`,
  );
  const remove = database.prepare(`DELETE FROM saved_opportunity WHERE ${identity}`);
  const insert = database.prepare(`INSERT INTO saved_opportunity
    (user_id, source_provider, board_id, source_id, title, employer, location, source_url, application_url, saved_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT (user_id, source_provider, board_id, source_id) DO NOTHING`);

  // Check revocation under the same write lock as the insert after the asynchronous lookups.
  const liveSession = database.prepare("SELECT 1 FROM session WHERE id = ? AND userId = ?");
  const save = database.transaction((sessionId: string, key: [string, string, string, string], snapshot: SavedOpportunity) => {
    if (!liveSession.get(sessionId, key[0])) return undefined;
    insert.run(...key, snapshot.title, snapshot.employer, snapshot.location,
      snapshot.sourceUrl, snapshot.applicationUrl, snapshot.savedAt);
    return find.get(...key);
  });

  const deleteSaved = database.transaction((sessionId: string, key: [string, string, string, string]) => {
    if (!liveSession.get(sessionId, key[0])) return false;
    remove.run(...key);
    return true;
  });

  return async (request: Request) => {
    try {
      const write = request.method === "POST" || request.method === "DELETE";
      if (!write && request.method !== "GET") return privateJson({ error: "invalid_method" }, 405);
      if (write && request.headers.get("Origin") !== origin) return privateJson({ error: "invalid_origin" }, 403);

      const headers = new Headers();
      const cookie = request.headers.get("cookie");
      if (cookie) headers.set("cookie", cookie);
      const session = await auth.api.getSession({ headers });
      if (!session) return privateJson({ error: "sign_in_required" }, 403);
      const userId = session.user.id;
      if (!write) return privateJson({ userId, opportunities: list.all(userId) });

      const body = await readBody(request);
      if (!body) return privateJson({ error: "invalid_json" }, 400);
      const originatingSessionId = session.session.id;
      async function sessionIsCurrent() {
        const current = await auth.api.getSession({ headers });
        return !request.signal.aborted &&
          current?.user.id === userId &&
          current.session.id === originatingSessionId &&
          liveSession.get(originatingSessionId, userId) !== undefined;
      }
      if (body.expectedUserId !== userId || !await sessionIsCurrent()) {
        return privateJson({ error: "account_changed" }, 409);
      }
      const { sourceProvider, boardId, sourceId } = body;
      if ((sourceProvider !== "lever" && sourceProvider !== "greenhouse" && sourceProvider !== "ashby") || typeof boardId !== "string" ||
        !/^(?=.{1,100}$)[a-z0-9_-]+(?:\.[a-z0-9_-]+)*$/i.test(boardId) ||
        typeof sourceId !== "string" || !/^[a-z0-9_-]{1,200}$/i.test(sourceId) ||
        (sourceProvider === "greenhouse" && !/^\d+$/.test(sourceId))) {
        return privateJson({ error: "invalid_listing" }, 400);
      }
      const key: [string, string, string, string] = [userId, sourceProvider, boardId, sourceId];
      if (request.method === "DELETE") {
        if (!deleteSaved.immediate(originatingSessionId, key)) {
          return privateJson({ error: "account_changed" }, 409);
        }
        return new Response(null, { status: 204, headers: privateHeaders });
      }

      const employer = EMPLOYERS.find((entry) => entry.provider === sourceProvider && entry.boardId === boardId);
      if (!employer) return privateJson({ error: "invalid_listing" }, 400);
      const existing = find.get(...key);
      if (existing) return privateJson(existing);

      const board = await retrieveBoard(employer);
      if (!board.ok) return privateJson({ error: "board_unavailable" }, 502);
      const opportunity = board.opportunities.find((entry) => entry.sourceId === sourceId);
      if (!opportunity) return privateJson({ error: "listing_not_found" }, 404);

      if (!await sessionIsCurrent()) {
        return privateJson({ error: "account_changed" }, 409);
      }
      const saved = save.immediate(originatingSessionId, key, {
        sourceProvider, boardId, sourceId,
        title: opportunity.title,
        employer: opportunity.companyName,
        location: [opportunity.location, ...(opportunity.additionalLocations ?? [])].filter(Boolean).join(" · ") || opportunity.country,
        sourceUrl: httpsLink(opportunity.sourceUrl),
        applicationUrl: httpsLink(opportunity.applicationUrl),
        savedAt: new Date().toISOString(),
      });
      return saved ? privateJson(saved) : privateJson({ error: "account_changed" }, 409);
    } catch {
      return privateJson({ error: "saved_unavailable" }, 503);
    }
  };
}
