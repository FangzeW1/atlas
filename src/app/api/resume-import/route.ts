import { handleResumeImport } from "@/lib/resume-import-handler";

export const runtime = "nodejs";
export async function POST(request: Request) {
  return handleResumeImport(request);
}
