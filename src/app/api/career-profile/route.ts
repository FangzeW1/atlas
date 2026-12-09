import { connection } from "next/server";
import { getAccountServices } from "@/lib/auth/server";
import { createCareerProfileHandler } from "@/lib/career-profile-persistence";
import { privateJson } from "@/lib/saved-opportunities-http";

async function handle(request: Request) {
  await connection();
  try {
    const { database, auth, origin } = getAccountServices();
    return await createCareerProfileHandler(database, auth, origin)(request);
  } catch {
    return privateJson({ error: "profile_unavailable" }, 503);
  }
}
export { handle as GET, handle as PUT, handle as DELETE };
