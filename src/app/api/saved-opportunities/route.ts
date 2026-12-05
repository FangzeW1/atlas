import { connection } from "next/server";
import { getAccountServices } from "@/lib/auth/server";
import { createSavedOpportunitiesHandler, privateJson } from "@/lib/saved-opportunities-http";

let handle: ReturnType<typeof createSavedOpportunitiesHandler> | undefined;

async function savedOpportunities(request: Request) {
  await connection();
  try {
    if (!handle) {
      const { database, auth, origin } = getAccountServices();
      handle = createSavedOpportunitiesHandler(database, auth, origin);
    }
    return await handle(request);
  } catch {
    return privateJson({ error: "saved_unavailable" }, 503);
  }
}

export { savedOpportunities as GET, savedOpportunities as POST, savedOpportunities as DELETE };
