export type SponsorStatus = "live" | "paused" | "waitlist" | "ended";

export type SponsorSlotKey =
  | "compare"
  | "stage_waterproofing"
  | "stage_paint"
  | "stage_tiles"
  | "stage_mep"
  | "dashboard_home"
  | "reports_tab"
  | "email_footer"
  | "pdf_footer"
  | "public_home"
  | "shared_tour";

export interface SponsorSlot {
  key: SponsorSlotKey;
  tier: 1 | 2 | 3;
  name: string;
  place: string;
  list_price: number;
  stage_keywords: string[];
  enabled: boolean;
  sort: number;
}

export interface SponsorRow {
  id: string;
  slot_key: SponsorSlotKey;
  brand: string;
  category: string | null;
  headline: string;
  body: string | null;
  cta_label: string | null;
  link_url: string | null;
  logo_path: string | null;
  image_path: string | null;
  starts_on: string | null;
  ends_on: string | null;
  status: SponsorStatus;
  monthly_price: number | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

/** What a page needs to draw one partner spot. */
export interface PartnerAd {
  id: string;
  slot: SponsorSlotKey;
  brand: string;
  headline: string;
  body: string | null;
  ctaLabel: string | null;
  /** First-party click URL (counts the click, then redirects). Null when no link. */
  href: string | null;
  logoUrl: string | null;
  imageUrl: string | null;
}

export const TIER_LABEL: Record<1 | 2 | 3, string> = {
  1: "Tier 1 · exclusive",
  2: "Tier 2 · checklist stages",
  3: "Tier 3 · one place each",
};

export const TIER_LIMIT: Record<1 | 2 | 3, number> = { 1: 1, 2: 4, 3: 6 };
