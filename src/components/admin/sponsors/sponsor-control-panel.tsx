"use client";

/* eslint-disable @next/next/no-img-element -- sponsor images come from the public sponsors bucket */
import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, ImagePlus, Loader2, Pencil, Plus, Trash2 } from "lucide-react";
import {
  deleteSponsor,
  saveSponsor,
  setClientSponsorsOff,
  setSlotEnabled,
  setSlotPrice,
  setSponsorStatus,
  setSponsorsEnabled,
  uploadSponsorAsset,
  type SponsorAdminData,
  type SponsorAdminSponsor,
} from "@/lib/actions/sponsors";
import { TIER_LABEL, TIER_LIMIT, type SponsorSlot, type SponsorStatus } from "@/lib/sponsors/types";
import { PartnerSpot } from "@/components/sponsors/partner-spot";
import { formatCurrency } from "@/lib/currency";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";

type Msg = { kind: "ok" | "error"; text: string } | null;

const STATUS_TEXT: Record<SponsorStatus, string> = {
  live: "Live",
  paused: "Paused",
  waitlist: "Waiting list",
  ended: "Ended",
};

function Toggle({
  checked,
  onChange,
  label,
  disabled,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn(
        "relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-50",
        checked ? "bg-[#4d7c0f]" : "bg-slate-300 dark:bg-slate-700"
      )}
    >
      <span
        className={cn(
          "inline-block h-5 w-5 rounded-full bg-white shadow transition-transform",
          checked ? "translate-x-5" : "translate-x-0.5"
        )}
      />
    </button>
  );
}

function fmtDate(d: string | null) {
  if (!d) return null;
  return new Date(`${d}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
}

function runText(s: SponsorAdminSponsor): { text: string; tone: string } {
  if (s.status !== "live") return { text: STATUS_TEXT[s.status], tone: "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300" };
  if (s.runningToday) return { text: "Showing now", tone: "bg-lime-100 text-[#3f5d12] dark:bg-lime-900/40 dark:text-lime-300" };
  return { text: "Live · outside dates", tone: "bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300" };
}

export function SponsorControlPanel({ data }: { data: SponsorAdminData }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<Msg>(null);
  const [editing, setEditing] = useState<{ slot: SponsorSlot; sponsor: SponsorAdminSponsor | null } | null>(null);

  function act(run: () => Promise<{ ok: boolean; error?: string }>, okText: string) {
    start(async () => {
      const r = await run();
      setMsg(r.ok ? { kind: "ok", text: okText } : { kind: "error", text: r.error ?? "Something went wrong." });
      router.refresh();
    });
  }

  const running = data.sponsors.filter((s) => s.runningToday);
  const booked = running.reduce((sum, s) => sum + (s.monthly_price ?? 0), 0);
  const views30 = data.sponsors.reduce((sum, s) => sum + s.views30, 0);
  const clicks30 = data.sponsors.reduce((sum, s) => sum + s.clicks30, 0);
  const tiers = useMemo(() => {
    const by: Record<1 | 2 | 3, SponsorSlot[]> = { 1: [], 2: [], 3: [] };
    data.slots.forEach((s) => by[s.tier].push(s));
    return by;
  }, [data.slots]);

  if (!data.installed) {
    return (
      <div className="ops-card flex items-start gap-3 p-5">
        <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-500" aria-hidden />
        <div>
          <p className="font-medium text-slate-900 dark:text-white">Ad slots are not set up in the database yet.</p>
          <p className="mt-1 text-sm text-slate-500">
            Run <code className="rounded bg-slate-100 px-1 dark:bg-slate-800">supabase/migrations/067_sponsor_slots.sql</code> in the
            Supabase SQL Editor, then reload this page.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      {/* Master switch and totals */}
      <div className="ops-card grid gap-px overflow-hidden p-0 sm:grid-cols-2 lg:grid-cols-5">
        <div className="flex items-center justify-between gap-4 bg-white p-5 lg:col-span-1 dark:bg-slate-900">
          <div>
            <p className="text-sm font-medium text-slate-900 dark:text-white">All ads</p>
            <p className="text-xs text-slate-500">{data.enabled ? "On across BuildView" : "Off everywhere"}</p>
          </div>
          <Toggle
            checked={data.enabled}
            label="Show ads across BuildView"
            disabled={pending}
            onChange={(v) => act(() => setSponsorsEnabled(v), v ? "Ads are on." : "All ads are off.")}
          />
        </div>
        {[
          { label: "Slots showing", value: `${data.slots.filter((s) => running.some((r) => r.slot_key === s.key) && s.enabled).length} of ${data.slots.length}` },
          { label: "Booked per month", value: formatCurrency(booked) },
          { label: "Views · 30 days", value: views30.toLocaleString("en-IN") },
          { label: "Clicks · 30 days", value: clicks30.toLocaleString("en-IN") },
        ].map((k) => (
          <div key={k.label} className="bg-white p-5 dark:bg-slate-900">
            <p className="text-xs font-medium text-slate-500">{k.label}</p>
            <p className="mt-1 font-display text-2xl font-bold tabular-nums text-slate-900 dark:text-white">{k.value}</p>
          </div>
        ))}
      </div>

      {msg ? (
        <p
          role={msg.kind === "error" ? "alert" : "status"}
          className={cn(
            "rounded-xl px-4 py-2.5 text-sm",
            msg.kind === "error" ? "bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-300" : "bg-lime-50 text-[#3f5d12] dark:bg-lime-950/40 dark:text-lime-300"
          )}
        >
          {msg.text}
        </p>
      ) : null}

      {([1, 2, 3] as const).map((tier) => (
        <section key={tier} className="space-y-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">{TIER_LABEL[tier]}</h2>
            <p className="text-sm text-slate-500">
              {TIER_LIMIT[tier]} {TIER_LIMIT[tier] === 1 ? "slot" : "slots"}
            </p>
          </div>
          <div className="space-y-3">
            {tiers[tier].map((slot) => (
              <SlotCard
                key={slot.key}
                slot={slot}
                sponsors={data.sponsors.filter((s) => s.slot_key === slot.key)}
                pending={pending}
                onEdit={(sponsor) => setEditing({ slot, sponsor })}
                act={act}
              />
            ))}
          </div>
        </section>
      ))}

      <ClientSwitches clients={data.clients} pending={pending} act={act} />

      <section className="ops-card p-5 text-sm text-slate-600 dark:text-slate-400">
        <h2 className="font-medium text-slate-900 dark:text-white">Never shown</h2>
        <p className="mt-1">
          Inside the tick sheet, next to any progress %, on the 3D scans, in the AI site summary, on invoices, issues and
          uploads, on sign-in pages and emails, in admin pages and on WhatsApp. Every spot is labelled “Partner” and BuildView
          counts views and clicks itself, without project names.
        </p>
      </section>

      {editing ? (
        <SponsorEditor
          slot={editing.slot}
          sponsor={editing.sponsor}
          onClose={() => setEditing(null)}
          onSaved={(text) => {
            setEditing(null);
            setMsg({ kind: "ok", text });
            router.refresh();
          }}
        />
      ) : null}
    </div>
  );
}

function SlotCard({
  slot,
  sponsors,
  pending,
  onEdit,
  act,
}: {
  slot: SponsorSlot;
  sponsors: SponsorAdminSponsor[];
  pending: boolean;
  onEdit: (s: SponsorAdminSponsor | null) => void;
  act: (run: () => Promise<{ ok: boolean; error?: string }>, okText: string) => void;
}) {
  const live = sponsors.find((s) => s.status === "live") ?? null;
  const others = sponsors.filter((s) => s !== live);
  const [price, setPrice] = useState(String(slot.list_price));

  return (
    <div className={cn("ops-card p-0", !slot.enabled && "opacity-70")}>
      <div className="flex flex-col gap-4 p-5 lg:flex-row lg:items-start">
        <div className="lg:w-72 lg:shrink-0">
          <div className="flex items-center gap-3">
            <Toggle
              checked={slot.enabled}
              label={`${slot.name} slot on`}
              disabled={pending}
              onChange={(v) => act(() => setSlotEnabled(slot.key, v), v ? `${slot.name} is on.` : `${slot.name} is off.`)}
            />
            <h3 className="font-medium text-slate-900 dark:text-white">{slot.name}</h3>
          </div>
          <p className="mt-2 text-sm text-slate-500">{slot.place}</p>
          <label className="mt-3 flex items-center gap-2 text-xs text-slate-500">
            List price / month ₹
            <Input
              value={price}
              inputMode="numeric"
              onChange={(e) => setPrice(e.target.value.replace(/[^\d]/g, ""))}
              onBlur={() => {
                if (Number(price) !== slot.list_price) act(() => setSlotPrice(slot.key, Number(price || 0)), "Price saved.");
              }}
              className="h-8 w-28 text-sm"
              aria-label={`${slot.name} list price`}
            />
          </label>
        </div>

        <div className="min-w-0 flex-1">
          {live ? (
            <SponsorLine sponsor={live} pending={pending} onEdit={() => onEdit(live)} act={act} />
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-dashed border-slate-300 p-4 dark:border-slate-700">
              <p className="text-sm text-slate-500">No live sponsor. This slot shows nothing.</p>
              <Button type="button" size="sm" className="ops-btn-primary" onClick={() => onEdit(null)}>
                <Plus className="mr-1 h-4 w-4" aria-hidden /> Add sponsor
              </Button>
            </div>
          )}

          {others.length ? (
            <div className="mt-3 space-y-2">
              <p className="text-xs font-medium text-slate-500">Other bookings for this slot</p>
              {others.map((s) => (
                <SponsorLine key={s.id} sponsor={s} pending={pending} compact onEdit={() => onEdit(s)} act={act} />
              ))}
            </div>
          ) : null}
          {live ? (
            <button type="button" onClick={() => onEdit(null)} className="mt-3 text-sm font-medium text-slate-600 hover:underline dark:text-slate-300">
              + Add to waiting list
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function SponsorLine({
  sponsor: s,
  pending,
  compact,
  onEdit,
  act,
}: {
  sponsor: SponsorAdminSponsor;
  pending: boolean;
  compact?: boolean;
  onEdit: () => void;
  act: (run: () => Promise<{ ok: boolean; error?: string }>, okText: string) => void;
}) {
  const run = runText(s);
  const dates = [fmtDate(s.starts_on), fmtDate(s.ends_on)].filter(Boolean).join(" – ");
  return (
    <div className={cn("flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 dark:border-slate-800", compact ? "p-3" : "p-4")}>
      <div className="flex h-10 w-16 shrink-0 items-center justify-center rounded-lg bg-slate-50 dark:bg-slate-800">
        {s.logoUrl ? <img src={s.logoUrl} alt="" className="max-h-8 max-w-14 object-contain" /> : <ImagePlus className="h-4 w-4 text-slate-400" aria-hidden />}
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-medium text-slate-900 dark:text-white">{s.brand}</span>
          <span className={cn("rounded-full px-2 py-0.5 text-xs font-medium", run.tone)}>{run.text}</span>
          {s.category ? <span className="text-xs text-slate-500">{s.category}</span> : null}
        </div>
        <p className="truncate text-sm text-slate-600 dark:text-slate-400">{s.headline}</p>
        <p className="text-xs text-slate-500">
          {dates || "No end date"}
          {s.monthly_price != null ? ` · ${formatCurrency(s.monthly_price)}/month` : ""}
          {` · ${s.views30.toLocaleString("en-IN")} views, ${s.clicks30.toLocaleString("en-IN")} clicks in 30 days`}
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        {s.status === "live" ? (
          <Button type="button" size="sm" variant="outline" disabled={pending} onClick={() => act(() => setSponsorStatus(s.id, "paused"), `${s.brand} paused.`)}>
            Pause
          </Button>
        ) : (
          <Button type="button" size="sm" variant="outline" disabled={pending} onClick={() => act(() => setSponsorStatus(s.id, "live"), `${s.brand} is live.`)}>
            Make live
          </Button>
        )}
        <Button type="button" size="sm" variant="outline" onClick={onEdit}>
          <Pencil className="mr-1 h-3.5 w-3.5" aria-hidden /> Edit
        </Button>
        {s.status !== "live" ? (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={pending}
            aria-label={`Delete ${s.brand}`}
            onClick={() => {
              if (window.confirm(`Delete ${s.brand} and its images? Its view counts are deleted too. This cannot be undone.`)) {
                act(() => deleteSponsor(s.id), `${s.brand} deleted.`);
              }
            }}
          >
            <Trash2 className="h-4 w-4 text-red-600" aria-hidden />
          </Button>
        ) : null}
      </div>
    </div>
  );
}

function ClientSwitches({
  clients,
  pending,
  act,
}: {
  clients: SponsorAdminData["clients"];
  pending: boolean;
  act: (run: () => Promise<{ ok: boolean; error?: string }>, okText: string) => void;
}) {
  if (!clients.length) return null;
  return (
    <section className="space-y-3">
      <div>
        <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">Clients</h2>
        <p className="text-sm text-slate-500">Turn ads off for a client&apos;s projects, for example when its own supplier competes with a partner.</p>
      </div>
      <div className="ops-card divide-y divide-slate-100 p-0 dark:divide-slate-800">
        {clients.map((c) => (
          <div key={c.id} className="flex items-center justify-between gap-4 px-5 py-3">
            <div className="min-w-0">
              <p className="truncate font-medium text-slate-900 dark:text-white">{c.company_name || c.name}</p>
              <p className="text-xs text-slate-500">{c.sponsors_off ? "No ads on this client's projects" : "Ads shown"}</p>
            </div>
            <Toggle
              checked={!c.sponsors_off}
              label={`Ads for ${c.company_name || c.name}`}
              disabled={pending}
              onChange={(on) => act(() => setClientSponsorsOff(c.id, !on), on ? "Ads on for this client." : "Ads off for this client.")}
            />
          </div>
        ))}
      </div>
    </section>
  );
}

function SponsorEditor({
  slot,
  sponsor,
  onClose,
  onSaved,
}: {
  slot: SponsorSlot;
  sponsor: SponsorAdminSponsor | null;
  onClose: () => void;
  onSaved: (text: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [brand, setBrand] = useState(sponsor?.brand ?? "");
  const [headline, setHeadline] = useState(sponsor?.headline ?? "");
  const [body, setBody] = useState(sponsor?.body ?? "");
  const [cta, setCta] = useState(sponsor?.cta_label ?? "");
  const [link, setLink] = useState(sponsor?.link_url ?? "");
  const [status, setStatus] = useState<SponsorStatus>(sponsor?.status ?? "live");
  const [logo, setLogo] = useState<File | null>(null);
  const [image, setImage] = useState<File | null>(null);
  const [removeLogo, setRemoveLogo] = useState(false);
  const [removeImage, setRemoveImage] = useState(false);

  const logoPreview = useMemo(() => (logo ? URL.createObjectURL(logo) : removeLogo ? null : sponsor?.logoUrl ?? null), [logo, removeLogo, sponsor]);
  const imagePreview = useMemo(() => (image ? URL.createObjectURL(image) : removeImage ? null : sponsor?.imageUrl ?? null), [image, removeImage, sponsor]);
  const showImage = slot.key === "dashboard_home";

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const form = new FormData(e.currentTarget);
    form.set("slot_key", slot.key);
    form.set("status", status);
    if (sponsor) form.set("id", sponsor.id);
    const saved = await saveSponsor(form);
    if (!saved.ok) {
      setBusy(false);
      setError(saved.error);
      return;
    }
    const id = saved.data.id;
    for (const [kind, file, remove] of [
      ["logo", logo, removeLogo],
      ["image", image, removeImage],
    ] as const) {
      if (!file && !remove) continue;
      const f = new FormData();
      f.set("id", id);
      f.set("kind", kind);
      if (file) f.set("file", file);
      const r = await uploadSponsorAsset(f);
      if (!r.ok) {
        setBusy(false);
        setError(`Saved, but the ${kind} failed: ${r.error}`);
        return;
      }
    }
    setBusy(false);
    onSaved(`${brand} saved.`);
  }

  return (
    <Dialog open onOpenChange={(o) => (!o && !busy ? onClose() : undefined)}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {sponsor ? `Edit ${sponsor.brand}` : "Add sponsor"} · {slot.name}
          </DialogTitle>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="sp-brand">Brand</Label>
              <Input id="sp-brand" name="brand" required maxLength={80} value={brand} onChange={(e) => setBrand(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="sp-cat">Category</Label>
              <Input id="sp-cat" name="category" maxLength={60} defaultValue={sponsor?.category ?? ""} placeholder="e.g. Cement" />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="sp-head">Headline (one line)</Label>
            <Input id="sp-head" name="headline" required maxLength={120} value={headline} onChange={(e) => setHeadline(e.target.value)} />
          </div>
          {slot.tier !== 2 ? (
            <div className="space-y-1.5">
              <Label htmlFor="sp-body">Extra line (optional)</Label>
              <Textarea id="sp-body" name="body" maxLength={240} rows={2} value={body} onChange={(e) => setBody(e.target.value)} />
            </div>
          ) : null}
          <div className="grid gap-4 sm:grid-cols-[1fr_10rem]">
            <div className="space-y-1.5">
              <Label htmlFor="sp-link">Link</Label>
              <Input id="sp-link" name="link_url" type="url" maxLength={500} placeholder="https://" value={link} onChange={(e) => setLink(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="sp-cta">Button text</Label>
              <Input id="sp-cta" name="cta_label" maxLength={30} placeholder="Learn more" value={cta} onChange={(e) => setCta(e.target.value)} />
            </div>
          </div>

          <div className={cn("grid gap-4", showImage ? "sm:grid-cols-2" : "")}>
            <ImageField label="Logo" hint="PNG, JPG, WebP or SVG, under 900 KB. Shown about 24 px tall." preview={logoPreview} onPick={(f) => { setLogo(f); setRemoveLogo(false); }} onRemove={() => { setLogo(null); setRemoveLogo(true); }} />
            {showImage ? (
              <ImageField label="Photo (dashboard card)" hint="Landscape, under 900 KB." preview={imagePreview} onPick={(f) => { setImage(f); setRemoveImage(false); }} onRemove={() => { setImage(null); setRemoveImage(true); }} />
            ) : null}
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <div className="space-y-1.5">
              <Label htmlFor="sp-start">Starts</Label>
              <Input id="sp-start" name="starts_on" type="date" defaultValue={sponsor?.starts_on ?? ""} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="sp-end">Ends</Label>
              <Input id="sp-end" name="ends_on" type="date" defaultValue={sponsor?.ends_on ?? ""} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="sp-price">Price / month ₹</Label>
              <Input id="sp-price" name="monthly_price" inputMode="numeric" defaultValue={sponsor?.monthly_price ?? slot.list_price} />
            </div>
          </div>

          <fieldset className="space-y-1.5">
            <legend className="text-sm font-medium">Status</legend>
            <div className="flex flex-wrap gap-2">
              {(Object.keys(STATUS_TEXT) as SponsorStatus[]).map((k) => (
                <button
                  key={k}
                  type="button"
                  aria-pressed={status === k}
                  onClick={() => setStatus(k)}
                  className={cn(
                    "min-h-9 rounded-full border px-3 text-sm font-medium",
                    status === k ? "border-slate-900 bg-slate-900 text-white dark:border-white dark:bg-white dark:text-slate-900" : "border-slate-200 text-slate-700 dark:border-slate-700 dark:text-slate-300"
                  )}
                >
                  {STATUS_TEXT[k]}
                </button>
              ))}
            </div>
          </fieldset>

          <div className="space-y-1.5">
            <Label htmlFor="sp-notes">Notes (staff only)</Label>
            <Textarea id="sp-notes" name="notes" rows={2} maxLength={1000} defaultValue={sponsor?.notes ?? ""} placeholder="Contact, invoice terms, creative approval" />
          </div>

          <div className="space-y-1.5">
            <p className="text-sm font-medium">Preview</p>
            <PartnerSpot
              variant={slot.key === "dashboard_home" ? "card" : slot.key === "compare" ? "band" : "line"}
              ad={{
                id: "preview",
                slot: slot.key,
                brand: brand || "Brand",
                headline: headline || "Headline",
                body: slot.tier !== 2 ? body || null : null,
                ctaLabel: cta || null,
                href: link ? "#" : null,
                logoUrl: logoPreview,
                imageUrl: showImage ? imagePreview : null,
              }}
            />
          </div>

          {error ? (
            <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950/40 dark:text-red-300">
              {error}
            </p>
          ) : null}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
              Cancel
            </Button>
            <Button type="submit" className="ops-btn-primary" disabled={busy}>
              {busy ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" aria-hidden /> : null}
              Save
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function ImageField({
  label,
  hint,
  preview,
  onPick,
  onRemove,
}: {
  label: string;
  hint: string;
  preview: string | null;
  onPick: (f: File) => void;
  onRemove: () => void;
}) {
  return (
    <div className="space-y-1.5">
      <p className="text-sm font-medium">{label}</p>
      <div className="flex items-center gap-3">
        <div className="flex h-14 w-24 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-slate-200 bg-slate-50 dark:border-slate-700 dark:bg-slate-800">
          {preview ? <img src={preview} alt="" className="max-h-12 max-w-[88px] object-contain" /> : <ImagePlus className="h-5 w-5 text-slate-400" aria-hidden />}
        </div>
        <div className="space-y-1">
          <label className="inline-flex cursor-pointer items-center rounded-md border border-slate-200 px-3 py-1.5 text-sm font-medium hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800">
            Upload
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp,image/svg+xml"
              className="sr-only"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) onPick(f);
                e.target.value = "";
              }}
            />
          </label>
          {preview ? (
            <button type="button" onClick={onRemove} className="ml-2 text-sm text-red-600 hover:underline">
              Remove
            </button>
          ) : null}
          <p className="text-xs text-slate-500">{hint}</p>
        </div>
      </div>
    </div>
  );
}
