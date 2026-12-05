import type { Opportunity } from "./types";

export type ListingIdentity = Pick<Opportunity, "sourceProvider" | "boardId" | "sourceId">;
export type SavedOpportunity = ListingIdentity & {
  title: string;
  employer: string;
  location: string | null;
  sourceUrl: string | null;
  applicationUrl: string | null;
  savedAt: string;
};

export function listingKey({ sourceProvider, boardId, sourceId }: ListingIdentity) {
  return JSON.stringify([sourceProvider, boardId, sourceId]);
}

export function httpsLink(value: string | null) {
  if (!value) return null;
  try {
    return new URL(value).protocol === "https:" ? value : null;
  } catch {
    return null;
  }
}
