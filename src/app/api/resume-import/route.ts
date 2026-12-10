import { handleResumeImport } from "@/lib/resume-import-handler";

export async function POST(request: Request) {
  return handleResumeImport(request);
}
