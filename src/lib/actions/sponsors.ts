"use server";

import { revalidatePath } from "next/cache";
import { requireStaffPermission } from "@/lib/auth/staff";
import { PublicError } from "@/lib/errors/public";
import { getErrorMessage } from "@/lib/errors/public";
import {
  SPONSOR_BUCKET,
  isRunningToday,
  sponsorAssetUrl,
  sponsorDb,
  todayIst,
} from "@/lib/sponsors/server";
import type { SponsorRow, SponsorSlot, SponsorSlotKey, SponsorStatus } from "@/lib/sponsors/types";

type Result<T = undefined> = { ok: true; data: T } | { ok: false; error: string };

const STATUSES: SponsorStatus[] = ["live", "paused", "waitlist", "ended"];
const IMAGE_TYPES: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/svg+xml": "svg",
};
/** Server actions accept about 1 MB per call. */
const MAX_IMAGE_BYTES = 900 * 1024;

export interface SponsorAdminSponsor extends SponsorRow {
  logoUrl: string | null;
  imageUrl: string | null;
  runningToday: boolean;
  views30: number;
  clicks30: number;
  viewsAll: number;
  clicksAll: number;
}

export interface SponsorAdminClient {
  id: string;
  name: string;
  company_name: string | null;
  dashboard_type: string | null;
  sponsors_off: boolean;
}

export interface SponsorAdminData {
  installed: boolean;
  enabled: boolean;
  slots: SponsorSlot[];
  sponsors: SponsorAdminSponsor[];
  clients: SponsorAdminClient[];
}

function done(): Result {
  revalidatePath("/admin/sponsors");
  return { ok: true, data: undefined };
}

export async function getSponsorAdminData(): Promise<SponsorAdminData> {
  await requireStaffPermission("read", "settings");
  const db = sponsorDb();
  const since = new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10);

  const [settings, slots, sponsors, stats, clients] = await Promise.all([
    db.from("platform_settings").select("sponsors_enabled").eq("id", "default").maybeSingle(),
    db.from("sponsor_slots").select("*").order("sort"),
    db.from("sponsors").select("*").order("created_at", { ascending: false }),
    db.from("sponsor_daily_stats").select("sponsor_id, day, views, clicks"),
    db.from("clients").select("id, name, company_name, dashboard_type, sponsors_off").is("deleted_at", null).order("name"),
  ]);

  if (slots.error || sponsors.error) {
    return { installed: false, enabled: false, slots: [], sponsors: [], clients: [] };
  }

  const totals = new Map<string, { v30: number; c30: number; v: number; c: number }>();
  for (const row of (stats.data ?? []) as { sponsor_id: string; day: string; views: number; clicks: number }[]) {
    const t = totals.get(row.sponsor_id) ?? { v30: 0, c30: 0, v: 0, c: 0 };
    t.v += row.views;
    t.c += row.clicks;
    if (row.day >= since) {
      t.v30 += row.views;
      t.c30 += row.clicks;
    }
    totals.set(row.sponsor_id, t);
  }

  const today = todayIst();
  return {
    installed: true,
    enabled: (settings.data as { sponsors_enabled?: boolean } | null)?.sponsors_enabled !== false,
    slots: (slots.data ?? []) as SponsorSlot[],
    sponsors: ((sponsors.data ?? []) as SponsorRow[]).map((s) => {
      const t = totals.get(s.id);
      return {
        ...s,
        logoUrl: sponsorAssetUrl(s.logo_path),
        imageUrl: sponsorAssetUrl(s.image_path),
        runningToday: isRunningToday(s, today),
        views30: t?.v30 ?? 0,
        clicks30: t?.c30 ?? 0,
        viewsAll: t?.v ?? 0,
        clicksAll: t?.c ?? 0,
      };
    }),
    clients: ((clients.data ?? []) as SponsorAdminClient[]).map((c) => ({ ...c, sponsors_off: Boolean(c.sponsors_off) })),
  };
}

function text(form: FormData, key: string, max: number, required = false): string | null {
  const raw = form.get(key);
  const value = typeof raw === "string" ? raw.trim() : "";
  if (!value) {
    if (required) throw new PublicError(`${key === "brand" ? "Brand" : "Headline"} is required.`);
    return null;
  }
  if (value.length > max) throw new PublicError(`Keep ${key.replace("_", " ")} under ${max} characters.`);
  return value;
}

function dateOrNull(form: FormData, key: string): string | null {
  const v = form.get(key);
  if (typeof v !== "string" || !v) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) throw new PublicError("Dates must be valid.");
  return v;
}

/** One live sponsor per slot, one slot per brand, Tier 1's category closed elsewhere. */
async function checkRules(candidate: { id?: string; slot_key: SponsorSlotKey; brand: string; category: string | null; status: SponsorStatus }) {
  if (candidate.status !== "live") return;
  const db = sponsorDb();
  const [{ data: live }, { data: slots }] = await Promise.all([
    db.from("sponsors").select("id, slot_key, brand, category").eq("status", "live"),
    db.from("sponsor_slots").select("key, tier, name"),
  ]);
  const others = ((live ?? []) as Pick<SponsorRow, "id" | "slot_key" | "brand" | "category">[]).filter((s) => s.id !== candidate.id);
  const slotName = (key: string) => (slots ?? []).find((s: { key: string }) => s.key === key)?.name ?? key;
  const tierOf = (key: string) => (slots ?? []).find((s: { key: string }) => s.key === key)?.tier as number | undefined;

  if (others.some((s) => s.slot_key === candidate.slot_key)) {
    throw new PublicError(`${slotName(candidate.slot_key)} already has a live sponsor. Pause or end it first, or save this one as Waiting list.`);
  }
  const sameBrand = others.find((s) => s.brand.trim().toLowerCase() === candidate.brand.trim().toLowerCase());
  if (sameBrand) {
    throw new PublicError(`${candidate.brand} is already live in ${slotName(sameBrand.slot_key)}. One brand holds one slot.`);
  }
  const cat = candidate.category?.trim().toLowerCase();
  if (cat) {
    const clash = others.find(
      (s) => s.category?.trim().toLowerCase() === cat && (tierOf(s.slot_key) === 1 || tierOf(candidate.slot_key) === 1)
    );
    if (clash) {
      throw new PublicError(`${clash.brand} (${slotName(clash.slot_key)}) holds the "${candidate.category}" category across the portal.`);
    }
  }
}

/** Create or update a sponsor's details. Images are uploaded separately. */
export async function saveSponsor(form: FormData): Promise<Result<{ id: string }>> {
  try {
    const actor = await requireStaffPermission("update", "settings");
    const id = (form.get("id") as string | null) || undefined;
    const slot_key = form.get("slot_key") as SponsorSlotKey;
    const status = form.get("status") as SponsorStatus;
    if (!STATUSES.includes(status)) throw new PublicError("Pick a status.");

    const db = sponsorDb();
    const { data: slot } = await db.from("sponsor_slots").select("key").eq("key", slot_key).maybeSingle();
    if (!slot) throw new PublicError("Pick a slot.");

    const link = text(form, "link_url", 500);
    if (link && !/^https?:\/\/[^\s]+$/i.test(link)) throw new PublicError("Link must start with https://");
    const priceRaw = (form.get("monthly_price") as string | null)?.replace(/[,\s₹]/g, "") ?? "";
    const monthly_price = priceRaw ? Number(priceRaw) : null;
    if (monthly_price !== null && (!Number.isFinite(monthly_price) || monthly_price < 0)) throw new PublicError("Price must be a number.");

    const row = {
      slot_key,
      brand: text(form, "brand", 80, true)!,
      category: text(form, "category", 60),
      headline: text(form, "headline", 120, true)!,
      body: text(form, "body", 240),
      cta_label: text(form, "cta_label", 30),
      link_url: link,
      starts_on: dateOrNull(form, "starts_on"),
      ends_on: dateOrNull(form, "ends_on"),
      status,
      monthly_price: monthly_price === null ? null : Math.round(monthly_price),
      notes: text(form, "notes", 1000),
      updated_at: new Date().toISOString(),
    };
    if (row.starts_on && row.ends_on && row.ends_on < row.starts_on) throw new PublicError("End date is before the start date.");

    await checkRules({ id, ...row });

    if (id) {
      const { error } = await db.from("sponsors").update(row).eq("id", id);
      if (error) throw error;
      done();
      return { ok: true, data: { id } };
    }
    const { data, error } = await db.from("sponsors").insert({ ...row, created_by: actor.user.id }).select("id").single();
    if (error) throw error;
    done();
    return { ok: true, data: { id: (data as { id: string }).id } };
  } catch (err) {
    return { ok: false, error: getErrorMessage(err, "Could not save the sponsor.") };
  }
}

/** Upload (or remove, with no file) the sponsor's logo or image. */
export async function uploadSponsorAsset(form: FormData): Promise<Result> {
  try {
    await requireStaffPermission("update", "settings");
    const id = form.get("id") as string;
    const kind = form.get("kind") === "image" ? "image" : "logo";
    const file = form.get("file");
    const db = sponsorDb();
    const { data: current } = await db.from("sponsors").select("logo_path, image_path").eq("id", id).maybeSingle();
    if (!current) throw new PublicError("Sponsor not found.");
    const column = kind === "image" ? "image_path" : "logo_path";
    const oldPath = (current as Record<string, string | null>)[column];

    let path: string | null = null;
    if (file instanceof File && file.size > 0) {
      const ext = IMAGE_TYPES[file.type];
      if (!ext) throw new PublicError("Use a PNG, JPG, WebP or SVG image.");
      if (file.size > MAX_IMAGE_BYTES) throw new PublicError("Image must be under 900 KB.");
      path = `${id}/${kind}-${Date.now()}.${ext}`;
      const { error } = await db.storage.from(SPONSOR_BUCKET).upload(path, file, { contentType: file.type, upsert: false });
      if (error) throw new PublicError("Upload failed. Run migration 067 first if the sponsors bucket is missing.");
    }

    const { error } = await db.from("sponsors").update({ [column]: path, updated_at: new Date().toISOString() }).eq("id", id);
    if (error) throw error;
    if (oldPath && oldPath !== path) await db.storage.from(SPONSOR_BUCKET).remove([oldPath]);
    return done();
  } catch (err) {
    return { ok: false, error: getErrorMessage(err, "Could not upload the image.") };
  }
}

export async function setSponsorStatus(id: string, status: SponsorStatus): Promise<Result> {
  try {
    await requireStaffPermission("update", "settings");
    if (!STATUSES.includes(status)) throw new PublicError("Unknown status.");
    const db = sponsorDb();
    const { data } = await db.from("sponsors").select("id, slot_key, brand, category").eq("id", id).maybeSingle();
    if (!data) throw new PublicError("Sponsor not found.");
    const s = data as Pick<SponsorRow, "id" | "slot_key" | "brand" | "category">;
    await checkRules({ ...s, status });
    const { error } = await db.from("sponsors").update({ status, updated_at: new Date().toISOString() }).eq("id", id);
    if (error) throw error;
    return done();
  } catch (err) {
    return { ok: false, error: getErrorMessage(err, "Could not change the status.") };
  }
}

export async function deleteSponsor(id: string): Promise<Result> {
  try {
    await requireStaffPermission("delete", "settings");
    const db = sponsorDb();
    const { data } = await db.from("sponsors").select("logo_path, image_path").eq("id", id).maybeSingle();
    const paths = [data?.logo_path, data?.image_path].filter(Boolean) as string[];
    const { error } = await db.from("sponsors").delete().eq("id", id);
    if (error) throw error;
    if (paths.length) await db.storage.from(SPONSOR_BUCKET).remove(paths);
    return done();
  } catch (err) {
    return { ok: false, error: getErrorMessage(err, "Could not delete the sponsor.") };
  }
}

export async function setSlotEnabled(key: SponsorSlotKey, enabled: boolean): Promise<Result> {
  try {
    await requireStaffPermission("update", "settings");
    const { error } = await sponsorDb().from("sponsor_slots").update({ enabled }).eq("key", key);
    if (error) throw error;
    return done();
  } catch (err) {
    return { ok: false, error: getErrorMessage(err, "Could not change the slot.") };
  }
}

export async function setSlotPrice(key: SponsorSlotKey, price: number): Promise<Result> {
  try {
    await requireStaffPermission("update", "settings");
    if (!Number.isFinite(price) || price < 0) throw new PublicError("Price must be a number.");
    const { error } = await sponsorDb().from("sponsor_slots").update({ list_price: Math.round(price) }).eq("key", key);
    if (error) throw error;
    return done();
  } catch (err) {
    return { ok: false, error: getErrorMessage(err, "Could not change the price.") };
  }
}

export async function setSponsorsEnabled(enabled: boolean): Promise<Result> {
  try {
    await requireStaffPermission("update", "settings");
    const { error } = await sponsorDb().from("platform_settings").update({ sponsors_enabled: enabled }).eq("id", "default");
    if (error) throw error;
    return done();
  } catch (err) {
    return { ok: false, error: getErrorMessage(err, "Could not change the switch.") };
  }
}

export async function setClientSponsorsOff(clientId: string, off: boolean): Promise<Result> {
  try {
    await requireStaffPermission("update", "settings");
    const { error } = await sponsorDb().from("clients").update({ sponsors_off: off }).eq("id", clientId);
    if (error) throw error;
    return done();
  } catch (err) {
    return { ok: false, error: getErrorMessage(err, "Could not change the client.") };
  }
}
