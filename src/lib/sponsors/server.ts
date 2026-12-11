import "server-only";
import { cache } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createServiceRoleClient } from "@/lib/supabase/admin";
import type { PartnerAd, SponsorRow, SponsorSlot, SponsorSlotKey } from "@/lib/sponsors/types";

export const SPONSOR_BUCKET = "sponsors";

/** Sponsor tables are not in the generated Database type; use an untyped client. */
export function sponsorDb(): SupabaseClient {
  return createServiceRoleClient() as unknown as SupabaseClient;
}

export function sponsorAssetUrl(path: string | null): string | null {
  if (!path) return null;
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!base) return null;
  return `${base}/storage/v1/object/public/${SPONSOR_BUCKET}/${path.split("/").map(encodeURIComponent).join("/")}`;
}

/** Today in India, as YYYY-MM-DD. */
export function todayIst(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
}

export function isRunningToday(s: Pick<SponsorRow, "status" | "starts_on" | "ends_on">, today = todayIst()) {
  if (s.status !== "live") return false;
  if (s.starts_on && s.starts_on > today) return false;
  if (s.ends_on && s.ends_on < today) return false;
  return true;
}

function toAd(s: SponsorRow): PartnerAd {
  return {
    id: s.id,
    slot: s.slot_key,
    brand: s.brand,
    headline: s.headline,
    body: s.body,
    ctaLabel: s.cta_label,
    href: s.link_url ? `/api/sponsors/${s.id}/click` : null,
    logoUrl: sponsorAssetUrl(s.logo_path),
    imageUrl: sponsorAssetUrl(s.image_path),
  };
}

/** Master switch + enabled slots + running sponsors, once per request. */
const loadLive = cache(async () => {
  const db = sponsorDb();
  const [settings, slots, sponsors] = await Promise.all([
    db.from("platform_settings").select("sponsors_enabled").eq("id", "default").maybeSingle(),
    db.from("sponsor_slots").select("*").eq("enabled", true),
    db.from("sponsors").select("*").eq("status", "live"),
  ]);
  // Before migration 067 these fail: show no ads.
  if (settings.error || slots.error || sponsors.error) return null;
  if (settings.data && settings.data.sponsors_enabled === false) return null;
  const today = todayIst();
  const enabled = (slots.data ?? []) as SponsorSlot[];
  const bySlot = new Map<SponsorSlotKey, SponsorRow>();
  for (const s of (sponsors.data ?? []) as SponsorRow[]) {
    if (isRunningToday(s, today)) bySlot.set(s.slot_key, s);
  }
  return { slots: enabled, bySlot };
});

const clientOptedOut = cache(async (clientId: string) => {
  const { data } = await sponsorDb().from("clients").select("sponsors_off").eq("id", clientId).maybeSingle();
  return Boolean((data as { sponsors_off?: boolean } | null)?.sponsors_off);
});

const clientOfProject = cache(async (projectId: string) => {
  const { data } = await sponsorDb().from("projects").select("client_id").eq("id", projectId).maybeSingle();
  return ((data as { client_id?: string | null } | null)?.client_id ?? null) as string | null;
});

const clientOfShare = cache(async (token: string) => {
  const { data } = await sponsorDb().from("tour_shares").select("project_id").eq("token", token.trim()).maybeSingle();
  const projectId = (data as { project_id?: string } | null)?.project_id;
  return projectId ? clientOfProject(projectId) : null;
});

export interface AdContext {
  clientId?: string | null;
  projectId?: string | null;
  shareToken?: string | null;
}

async function blockedFor(ctx: AdContext): Promise<boolean> {
  let clientId = ctx.clientId ?? null;
  if (!clientId && ctx.projectId) clientId = await clientOfProject(ctx.projectId);
  if (!clientId && ctx.shareToken) clientId = await clientOfShare(ctx.shareToken);
  return clientId ? clientOptedOut(clientId) : false;
}

export async function countSponsor(id: string, kind: "view" | "click") {
  try {
    await sponsorDb().rpc("sponsor_bump", {
      p_sponsor: id,
      p_views: kind === "view" ? 1 : 0,
      p_clicks: kind === "click" ? 1 : 0,
    });
  } catch {
    // Counting must never break a page.
  }
}

/** The partner for a fixed slot, or null. Counts one view when shown. */
export async function getPartnerAd(slot: SponsorSlotKey, ctx: AdContext = {}, countView = true): Promise<PartnerAd | null> {
  try {
    const live = await loadLive();
    if (!live) return null;
    if (!live.slots.some((s) => s.key === slot)) return null;
    const sponsor = live.bySlot.get(slot);
    if (!sponsor) return null;
    if (await blockedFor(ctx)) return null;
    if (countView) await countSponsor(sponsor.id, "view");
    return toAd(sponsor);
  } catch (err) {
    console.error("[sponsors] getPartnerAd", slot, err);
    return null;
  }
}

/** Tier 2: the stage partner whose keywords match the open stage text. */
export async function getStagePartnerAd(projectId: string, stageText: string): Promise<PartnerAd | null> {
  try {
    const live = await loadLive();
    if (!live) return null;
    const text = stageText.toLowerCase();
    const slot = live.slots
      .filter((s) => s.tier === 2 && live.bySlot.has(s.key))
      .sort((a, b) => a.sort - b.sort)
      .find((s) => s.stage_keywords.some((k) => k && text.includes(k.toLowerCase())));
    if (!slot) return null;
    return getPartnerAd(slot.key, { projectId });
  } catch (err) {
    console.error("[sponsors] getStagePartnerAd", err);
    return null;
  }
}
