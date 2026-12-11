"use server";

import { getCurrentUser } from "@/lib/actions/auth";
import { getStagePartnerAd } from "@/lib/sponsors/server";
import type { PartnerAd } from "@/lib/sponsors/types";

/** Tier 2 line under the checklist, matched to the open stage. */
export async function getChecklistPartner(projectId: string, stageText: string): Promise<PartnerAd | null> {
  if (typeof projectId !== "string" || typeof stageText !== "string" || !stageText.trim()) return null;
  const user = await getCurrentUser();
  if (!user) return null;
  return getStagePartnerAd(projectId, stageText.slice(0, 400));
}
