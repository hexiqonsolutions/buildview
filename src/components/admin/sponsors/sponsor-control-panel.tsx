"use client";

/* eslint-disable @next/next/no-img-element -- sponsor images come from the public sponsors bucket */
import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  Clock,
  Columns2,
  Eye,
  FileDown,
  FileText,
  Globe,
  ImagePlus,
  IndianRupee,
  LayoutDashboard,
  ListChecks,
  Loader2,
  Mail,
  Megaphone,
  MousePointerClick,
  PauseCircle,
  Pencil,
  PlayCircle,
  Plus,
  Search,
  Share2,
  Trash2,
  XCircle,
  type LucideIcon,
} from "lucide-react";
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
import { TIER_LIMIT, type SponsorSlot, type SponsorSlotKey, type SponsorStatus } from "@/lib/sponsors/types";
import { PartnerSpot } from "@/components/sponsors/partner-spot";
import { formatCurrency } from "@/lib/currency";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

type Msg = { kind: "ok" | "error"; text: string } | null;
type Act = (run: () => Promise<{ ok: boolean; error?: string }>, okText: string) => void;
type View = "all" | 1 | 2 | 3 | "clients";

const STATUS_TEXT: Record<SponsorStatus, string> = {
  live: "Live",
  paused: "Paused",
  waitlist: "Waiting list",
  ended: "Ended",
};

const SLOT_ICON: Record<SponsorSlotKey, LucideIcon> = {
  compare: Columns2,
  stage_waterproofing: ListChecks,
  stage_paint: ListChecks,
  stage_tiles: ListChecks,
  stage_mep: ListChecks,
  dashboard_home: LayoutDashboard,
  reports_tab: FileText,
  email_footer: Mail,
  pdf_footer: FileDown,
  public_home: Globe,
  shared_tour: Share2,
};

const TIER_META: Record<1 | 2 | 3, { title: string; blurb: string; chip: string; tile: string }> = {
  1: {
    title: "Tier 1 · Exclusive",
    blurb: "One sponsor owns Compare scans, the screen builders share in meetings. Their category is closed everywhere else.",
    chip: "bg-amber-100 text-amber-900 ring-amber-200 dark:bg-amber-900/40 dark:text-amber-200 dark:ring-amber-800",
    tile: "bg-amber-50 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300",
  },
  2: {
    title: "Tier 2 · Checklist stages",
    blurb: "One material partner per stage group, shown as a single line under the checklist only while that stage is open.",
    chip: "bg-lime-100 text-[#3f5d12] ring-lime-200 dark:bg-lime-900/40 dark:text-lime-200 dark:ring-lime-800",
    tile: "bg-lime-50 text-[#4d7c0f] dark:bg-lime-900/30 dark:text-lime-300",
  },
  3: {
    title: "Tier 3 · One place each",
    blurb: "Six quiet spots across the website, portal, emails and reports. One brand per place, no rotation.",
    chip: "bg-sky-100 text-sky-900 ring-sky-200 dark:bg-sky-900/40 dark:text-sky-200 dark:ring-sky-800",
    tile: "bg-sky-50 text-sky-700 dark:bg-sky-900/30 dark:text-sky-300",
  },
};

function Toggle({
  checked,
  onChange,
  label,
  disabled,
  showText,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  disabled?: boolean;
  showText?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className="group inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4d7c0f] focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 dark:focus-visible:ring-offset-slate-900"
    >
      <span
        className={cn(
          "relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors duration-200",
          checked ? "bg-[#4d7c0f]" : "bg-slate-300 dark:bg-slate-600"
        )}
      >
        <span
          className={cn(
            "inline-block h-5 w-5 rounded-full bg-white shadow-sm transition-transform duration-200",
            checked ? "translate-x-5" : "translate-x-0.5"
          )}
        />
      </span>
      {showText ? (
        <span className={cn("w-7 text-left text-sm font-medium", checked ? "text-[#3f5d12] dark:text-lime-300" : "text-slate-500")}>
          {checked ? "On" : "Off"}
        </span>
      ) : null}
    </button>
  );
}

function fmtDate(d: string | null) {
  if (!d) return null;
  return new Date(`${d}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
}

function statusPill(s: SponsorAdminSponsor): { text: string; icon: LucideIcon; tone: string } {
  if (s.status === "paused") return { text: "Paused", icon: PauseCircle, tone: "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300" };
  if (s.status === "waitlist") return { text: "Waiting list", icon: Clock, tone: "bg-violet-50 text-violet-800 dark:bg-violet-900/40 dark:text-violet-200" };
  if (s.status === "ended") return { text: "Ended", icon: XCircle, tone: "bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400" };
  if (s.runningToday) return { text: "Showing now", icon: CheckCircle2, tone: "bg-lime-100 text-[#3f5d12] dark:bg-lime-900/40 dark:text-lime-200" };
  return { text: "Live · outside dates", icon: CalendarDays, tone: "bg-amber-100 text-amber-900 dark:bg-amber-900/40 dark:text-amber-200" };
}

function ctr(views: number, clicks: number) {
  if (!views) return "—";
  return `${((clicks / views) * 100).toFixed(1)}%`;
}

export function SponsorControlPanel({ data }: { data: SponsorAdminData }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<Msg>(null);
  const [view, setView] = useState<View>("all");
  const [editing, setEditing] = useState<{ slot: SponsorSlot; sponsor: SponsorAdminSponsor | null } | null>(null);

  const act: Act = (run, okText) => {
    start(async () => {
      const r = await run();
      setMsg(r.ok ? { kind: "ok", text: okText } : { kind: "error", text: r.error ?? "Something went wrong." });
      router.refresh();
    });
  };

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

  const showingKeys = new Set(
    data.sponsors.filter((s) => s.runningToday).map((s) => s.slot_key)
  );
  const showingSlots = data.slots.filter((s) => s.enabled && showingKeys.has(s.key));
  const running = data.sponsors.filter((s) => s.runningToday);
  const booked = running.reduce((sum, s) => sum + (s.monthly_price ?? 0), 0);
  const listTotal = data.slots.reduce((sum, s) => sum + s.list_price, 0);
  const views30 = data.sponsors.reduce((sum, s) => sum + s.views30, 0);
  const clicks30 = data.sponsors.reduce((sum, s) => sum + s.clicks30, 0);
  const filledOf = (tier: 1 | 2 | 3) => tiers[tier].filter((s) => data.sponsors.some((x) => x.slot_key === s.key && x.status === "live")).length;
  const clientsOff = data.clients.filter((c) => c.sponsors_off).length;
  const fillPct = data.slots.length ? Math.round((showingSlots.length / data.slots.length) * 100) : 0;

  const tabs: { key: View; label: string; count?: string }[] = [
    { key: "all", label: "All slots" },
    { key: 1, label: "Tier 1", count: `${filledOf(1)}/${TIER_LIMIT[1]}` },
    { key: 2, label: "Tier 2", count: `${filledOf(2)}/${TIER_LIMIT[2]}` },
    { key: 3, label: "Tier 3", count: `${filledOf(3)}/${TIER_LIMIT[3]}` },
    { key: "clients", label: "Clients", count: clientsOff ? `${clientsOff} off` : undefined },
  ];

  return (
    <div className="space-y-6">
      {/* Master switch */}
      <div
        className={cn(
          "flex flex-col gap-4 rounded-2xl border p-5 sm:flex-row sm:items-center sm:justify-between",
          data.enabled
            ? "border-[#4d7c0f]/25 bg-gradient-to-r from-lime-50 to-white dark:from-lime-950/40 dark:to-slate-900"
            : "border-red-200 bg-red-50 dark:border-red-900 dark:bg-red-950/40"
        )}
      >
        <div className="flex items-start gap-4">
          <div
            className={cn(
              "flex h-12 w-12 shrink-0 items-center justify-center rounded-xl",
              data.enabled ? "bg-[#4d7c0f] text-white" : "bg-red-600 text-white"
            )}
          >
            <Megaphone className="h-6 w-6" aria-hidden />
          </div>
          <div>
            <p className="font-display text-lg font-semibold text-slate-900 dark:text-white">
              {data.enabled ? "Ads are on across BuildView" : "All ads are off"}
            </p>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              {data.enabled
                ? `${showingSlots.length} of ${data.slots.length} slots showing a sponsor right now.`
                : "No partner spot shows anywhere until you turn this back on. Bookings are kept."}
            </p>
          </div>
        </div>
        <Toggle
          checked={data.enabled}
          label="Show ads across BuildView"
          disabled={pending}
          showText
          onChange={(v) => act(() => setSponsorsEnabled(v), v ? "Ads are on." : "All ads are off.")}
        />
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi icon={IndianRupee} label="Booked per month" value={formatCurrency(booked)} sub={`of ${formatCurrency(listTotal)} at list`} />
        <Kpi icon={Megaphone} label="Slots showing" value={`${showingSlots.length} / ${data.slots.length}`}>
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800" aria-hidden>
            <div className="h-full rounded-full bg-[#4d7c0f]" style={{ width: `${fillPct}%` }} />
          </div>
        </Kpi>
        <Kpi icon={Eye} label="Views · 30 days" value={views30.toLocaleString("en-IN")} sub="Counted by BuildView" />
        <Kpi icon={MousePointerClick} label="Clicks · 30 days" value={clicks30.toLocaleString("en-IN")} sub={`Click rate ${ctr(views30, clicks30)}`} />
      </div>

      {/* View switcher */}
      <div role="tablist" aria-label="Show" className="flex gap-1.5 overflow-x-auto rounded-xl bg-slate-100 p-1 dark:bg-slate-800/60">
        {tabs.map((t) => (
          <button
            key={String(t.key)}
            type="button"
            role="tab"
            aria-selected={view === t.key}
            onClick={() => setView(t.key)}
            className={cn(
              "inline-flex min-h-10 shrink-0 items-center gap-2 whitespace-nowrap rounded-lg px-3.5 text-sm font-medium transition-colors",
              view === t.key
                ? "bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-white"
                : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
            )}
          >
            {t.label}
            {t.count ? <span className="rounded-md bg-slate-200/70 px-1.5 py-px text-xs tabular-nums dark:bg-slate-700">{t.count}</span> : null}
          </button>
        ))}
      </div>

      {msg ? (
        <div
          role={msg.kind === "error" ? "alert" : "status"}
          className={cn(
            "flex items-start gap-2 rounded-xl px-4 py-3 text-sm",
            msg.kind === "error" ? "bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-300" : "bg-lime-50 text-[#3f5d12] dark:bg-lime-950/40 dark:text-lime-300"
          )}
        >
          {msg.kind === "error" ? <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden /> : <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />}
          <span className="flex-1">{msg.text}</span>
          <button type="button" onClick={() => setMsg(null)} className="text-xs underline-offset-2 hover:underline">
            Dismiss
          </button>
        </div>
      ) : null}

      {view !== "clients"
        ? ([1, 2, 3] as const)
            .filter((tier) => view === "all" || view === tier)
            .map((tier) => (
              <section key={tier} aria-labelledby={`tier-${tier}`} className="space-y-3">
                <div className="flex flex-wrap items-end justify-between gap-3">
                  <div className="max-w-2xl">
                    <div className="flex items-center gap-2">
                      <span className={cn("rounded-md px-2 py-0.5 text-xs font-semibold ring-1 ring-inset", TIER_META[tier].chip)}>T{tier}</span>
                      <h2 id={`tier-${tier}`} className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                        {TIER_META[tier].title}
                      </h2>
                    </div>
                    <p className="mt-1 text-sm text-slate-500">{TIER_META[tier].blurb}</p>
                  </div>
                  <p className="whitespace-nowrap text-sm text-slate-500">
                    <span className="font-semibold tabular-nums text-slate-900 dark:text-white">{filledOf(tier)}</span> of {TIER_LIMIT[tier]} filled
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
            ))
        : null}

      {view === "clients" || view === "all" ? <ClientSwitches clients={data.clients} pending={pending} act={act} /> : null}

      {view === "all" ? (
        <details className="group ops-card p-0">
          <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 px-5 py-3 font-medium text-slate-900 dark:text-white">
            Where ads never show
            <ChevronDown className="h-4 w-4 text-slate-400 transition-transform group-open:rotate-180" aria-hidden />
          </summary>
          <ul className="grid gap-2 border-t border-slate-100 px-5 py-4 text-sm text-slate-600 sm:grid-cols-2 dark:border-slate-800 dark:text-slate-400">
            {[
              "Inside the tick sheet: steps, Mark done, Verify, Edit steps, side ticks",
              "Next to any progress %, S-curve or heat map",
              "On or between the 3D scan viewers",
              "In the AI “This week on site” summary",
              "Invoices, issues, uploads and their emails",
              "Sign-in, password and verify pages and emails",
              "Admin pages and WhatsApp messages",
              "Every spot says “Partner”; sponsors never see project names",
            ].map((t) => (
              <li key={t} className="flex gap-2">
                <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" aria-hidden />
                {t}
              </li>
            ))}
          </ul>
        </details>
      ) : null}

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

function Kpi({
  icon: Icon,
  label,
  value,
  sub,
  children,
}: {
  icon: LucideIcon;
  label: string;
  value: string;
  sub?: string;
  children?: React.ReactNode;
}) {
  return (
    <div className="ops-card p-4">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-medium text-slate-500">{label}</p>
        <Icon className="h-4 w-4 text-slate-400" aria-hidden />
      </div>
      <p className="mt-1.5 font-display text-2xl font-bold tabular-nums text-slate-900 dark:text-white">{value}</p>
      {sub ? <p className="mt-0.5 text-xs text-slate-500">{sub}</p> : null}
      {children}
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
  act: Act;
}) {
  const live = sponsors.find((s) => s.status === "live") ?? null;
  const others = sponsors.filter((s) => s !== live);
  const [price, setPrice] = useState(String(slot.list_price));
  const Icon = SLOT_ICON[slot.key] ?? Megaphone;

  return (
    <article className={cn("ops-card overflow-hidden p-0 transition-opacity", !slot.enabled && "opacity-75")}>
      <div className="grid gap-0 md:grid-cols-[minmax(0,17rem)_1fr]">
        {/* Slot */}
        <div className="flex flex-col gap-3 border-b border-slate-100 p-5 md:border-b-0 md:border-r dark:border-slate-800">
          <div className="flex items-start gap-3">
            <div className={cn("flex h-10 w-10 shrink-0 items-center justify-center rounded-xl", TIER_META[slot.tier].tile)}>
              <Icon className="h-5 w-5" aria-hidden />
            </div>
            <div className="min-w-0">
              <h3 className="font-medium leading-tight text-slate-900 dark:text-white">{slot.name}</h3>
              <p className="mt-1 text-xs leading-relaxed text-slate-500">{slot.place}</p>
            </div>
          </div>
          <div className="mt-auto flex items-center justify-between gap-3">
            <label className="flex items-center gap-1.5 text-xs text-slate-500">
              <span className="sr-only">{slot.name} list price per month</span>
              <span aria-hidden>₹</span>
              <Input
                value={price}
                inputMode="numeric"
                onChange={(e) => setPrice(e.target.value.replace(/[^\d]/g, ""))}
                onBlur={() => {
                  if (Number(price) !== slot.list_price) act(() => setSlotPrice(slot.key, Number(price || 0)), `${slot.name} list price saved.`);
                }}
                className="h-9 w-24 text-sm tabular-nums"
              />
              <span className="whitespace-nowrap">/ month</span>
            </label>
            <Toggle
              checked={slot.enabled}
              label={`${slot.name} slot`}
              disabled={pending}
              showText
              onChange={(v) => act(() => setSlotEnabled(slot.key, v), v ? `${slot.name} is on.` : `${slot.name} is off.`)}
            />
          </div>
        </div>

        {/* Sponsor */}
        <div className="min-w-0 p-5">
          {live ? (
            <SponsorLine sponsor={live} pending={pending} onEdit={() => onEdit(live)} act={act} />
          ) : (
            <div className="flex h-full flex-col items-start justify-center gap-3 rounded-xl border border-dashed border-slate-300 bg-slate-50/60 p-5 sm:flex-row sm:items-center sm:justify-between dark:border-slate-700 dark:bg-slate-900/40">
              <div>
                <p className="text-sm font-medium text-slate-900 dark:text-white">Open slot</p>
                <p className="text-sm text-slate-500">Shows nothing until you add a live sponsor.</p>
              </div>
              <Button type="button" className="ops-btn-primary min-h-10" onClick={() => onEdit(null)}>
                <Plus className="mr-1 h-4 w-4" aria-hidden /> Add sponsor
              </Button>
            </div>
          )}

          {others.length || live ? (
            <details className="group mt-3">
              <summary className="inline-flex min-h-9 cursor-pointer list-none items-center gap-1.5 rounded-md text-sm font-medium text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white">
                <ChevronDown className="h-4 w-4 transition-transform group-open:rotate-180" aria-hidden />
                Waiting list & past bookings
                <span className="rounded-md bg-slate-100 px-1.5 text-xs tabular-nums dark:bg-slate-800">{others.length}</span>
              </summary>
              <div className="mt-2 space-y-2">
                {others.map((s) => (
                  <SponsorLine key={s.id} sponsor={s} pending={pending} compact onEdit={() => onEdit(s)} act={act} />
                ))}
                <button
                  type="button"
                  onClick={() => onEdit(null)}
                  className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-dashed border-slate-300 px-3 text-sm font-medium text-slate-600 hover:border-slate-400 hover:text-slate-900 dark:border-slate-700 dark:text-slate-300"
                >
                  <Plus className="h-4 w-4" aria-hidden /> Add to waiting list
                </button>
              </div>
            </details>
          ) : null}
        </div>
      </div>
    </article>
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
  act: Act;
}) {
  const pill = statusPill(s);
  const PillIcon = pill.icon;
  const dates = [fmtDate(s.starts_on), fmtDate(s.ends_on)].filter(Boolean).join(" – ");
  return (
    <div className={cn("flex flex-col gap-4 sm:flex-row sm:items-center", compact && "rounded-xl border border-slate-200 p-3 dark:border-slate-800")}>
      <div className="flex min-w-0 flex-1 items-start gap-3">
        <div
          className={cn(
            "flex shrink-0 items-center justify-center overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-800",
            compact ? "h-10 w-14" : "h-14 w-20"
          )}
        >
          {s.logoUrl ? (
            <img src={s.logoUrl} alt="" className={cn("object-contain", compact ? "max-h-7 max-w-12" : "max-h-10 max-w-16")} />
          ) : (
            <span className="text-sm font-semibold uppercase text-slate-400" aria-hidden>
              {s.brand
                .split(/\s+/)
                .slice(0, 2)
                .map((w) => w.charAt(0))
                .join("")}
            </span>
          )}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold text-slate-900 dark:text-white">{s.brand}</span>
            <span className={cn("inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium", pill.tone)}>
              <PillIcon className="h-3.5 w-3.5" aria-hidden />
              {pill.text}
            </span>
            {s.category ? <span className="whitespace-nowrap text-xs text-slate-500">{s.category}</span> : null}
          </div>
          <p className="mt-0.5 line-clamp-1 text-sm text-slate-600 dark:text-slate-400" title={s.headline}>
            {s.headline}
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500">
            <span className="inline-flex items-center gap-1">
              <CalendarDays className="h-3.5 w-3.5" aria-hidden />
              {dates || "No end date"}
            </span>
            {s.monthly_price != null ? (
              <span className="inline-flex items-center gap-1 tabular-nums">
                <IndianRupee className="h-3.5 w-3.5" aria-hidden />
                {formatCurrency(s.monthly_price).replace("₹", "")} / month
              </span>
            ) : null}
            {!compact ? (
              <>
                <span className="inline-flex items-center gap-1 tabular-nums">
                  <Eye className="h-3.5 w-3.5" aria-hidden />
                  {s.views30.toLocaleString("en-IN")} views
                </span>
                <span className="inline-flex items-center gap-1 tabular-nums">
                  <MousePointerClick className="h-3.5 w-3.5" aria-hidden />
                  {s.clicks30.toLocaleString("en-IN")} clicks · {ctr(s.views30, s.clicks30)}
                </span>
                <span className="text-slate-400">last 30 days</span>
              </>
            ) : null}
          </div>
        </div>
      </div>
      <div className="flex shrink-0 flex-wrap gap-2">
        <Button type="button" size="sm" variant="outline" className="min-h-9" onClick={onEdit}>
          <Pencil className="mr-1 h-3.5 w-3.5" aria-hidden /> Edit
        </Button>
        {s.status === "live" ? (
          <Button type="button" size="sm" variant="outline" className="min-h-9" disabled={pending} onClick={() => act(() => setSponsorStatus(s.id, "paused"), `${s.brand} paused.`)}>
            <PauseCircle className="mr-1 h-3.5 w-3.5" aria-hidden /> Pause
          </Button>
        ) : (
          <Button type="button" size="sm" variant="outline" className="min-h-9" disabled={pending} onClick={() => act(() => setSponsorStatus(s.id, "live"), `${s.brand} is live.`)}>
            <PlayCircle className="mr-1 h-3.5 w-3.5" aria-hidden /> Make live
          </Button>
        )}
        {s.status !== "live" ? (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="min-h-9 text-red-600 hover:bg-red-50 hover:text-red-700 dark:hover:bg-red-950/40"
            disabled={pending}
            aria-label={`Delete ${s.brand}`}
            onClick={() => {
              if (window.confirm(`Delete ${s.brand} and its images? Its view counts are deleted too. This cannot be undone.`)) {
                act(() => deleteSponsor(s.id), `${s.brand} deleted.`);
              }
            }}
          >
            <Trash2 className="h-4 w-4" aria-hidden />
          </Button>
        ) : null}
      </div>
    </div>
  );
}

function ClientSwitches({ clients, pending, act }: { clients: SponsorAdminData["clients"]; pending: boolean; act: Act }) {
  const [q, setQ] = useState("");
  if (!clients.length) return null;
  const shown = clients.filter((c) => `${c.company_name ?? ""} ${c.name}`.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <section aria-labelledby="clients-head" className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="max-w-2xl">
          <h2 id="clients-head" className="font-display text-lg font-semibold text-slate-900 dark:text-white">
            Clients
          </h2>
          <p className="mt-1 text-sm text-slate-500">
            Turn ads off for a client&apos;s projects, for example when its own supplier competes with a partner.
          </p>
        </div>
        {clients.length > 5 ? (
          <label className="relative">
            <span className="sr-only">Search clients</span>
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden />
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search clients" className="h-10 w-56 pl-9" />
          </label>
        ) : null}
      </div>
      <ul className="ops-card divide-y divide-slate-100 p-0 dark:divide-slate-800">
        {shown.map((c) => {
          const name = c.company_name || c.name;
          return (
            <li key={c.id} className="flex items-center justify-between gap-4 px-5 py-2.5">
              <div className="flex min-w-0 items-center gap-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-slate-100 text-sm font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                  {name.charAt(0).toUpperCase()}
                </span>
                <div className="min-w-0">
                  <p className="truncate font-medium text-slate-900 dark:text-white">{name}</p>
                  <p className="text-xs text-slate-500">{c.sponsors_off ? "No ads on this client's projects" : "Ads shown on this client's projects"}</p>
                </div>
              </div>
              <Toggle
                checked={!c.sponsors_off}
                label={`Ads for ${name}`}
                disabled={pending}
                showText
                onChange={(on) => act(() => setClientSponsorsOff(c.id, !on), on ? `Ads on for ${name}.` : `Ads off for ${name}.`)}
              />
            </li>
          );
        })}
        {!shown.length ? <li className="px-5 py-4 text-sm text-slate-500">No client matches “{q}”.</li> : null}
      </ul>
    </section>
  );
}

function Field({ label, htmlFor, hint, count, children }: { label: string; htmlFor: string; hint?: string; count?: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-baseline justify-between gap-2">
        <Label htmlFor={htmlFor}>{label}</Label>
        {count ? <span className="text-xs tabular-nums text-slate-400">{count}</span> : null}
      </div>
      {children}
      {hint ? <p className="text-xs text-slate-500">{hint}</p> : null}
    </div>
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
  const Icon = SLOT_ICON[slot.key] ?? Megaphone;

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

  const section = "space-y-4 rounded-xl border border-slate-200 p-4 dark:border-slate-800";
  const sectionTitle = "text-sm font-semibold text-slate-900 dark:text-white";

  return (
    <Dialog open onOpenChange={(o) => (!o && !busy ? onClose() : undefined)}>
      <DialogContent className="flex max-h-[92vh] max-w-5xl flex-col gap-0 overflow-hidden p-0">
        <DialogHeader className="shrink-0 border-b border-slate-100 px-6 py-4 dark:border-slate-800">
          <div className="flex items-center gap-3 pr-6">
            <div className={cn("flex h-10 w-10 shrink-0 items-center justify-center rounded-xl", TIER_META[slot.tier].tile)}>
              <Icon className="h-5 w-5" aria-hidden />
            </div>
            <div>
              <DialogTitle className="font-display text-lg">{sponsor ? `Edit ${sponsor.brand}` : "Add sponsor"}</DialogTitle>
              <DialogDescription>
                Tier {slot.tier} · {slot.name}
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <form onSubmit={submit} className="flex min-h-0 flex-1 flex-col">
          <div className="grid min-h-0 flex-1 gap-6 overflow-y-auto px-6 py-5 lg:grid-cols-[minmax(0,1fr)_20rem]">
            <div className="space-y-4">
              <div className={section}>
                <p className={sectionTitle}>Brand</p>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Brand name" htmlFor="sp-brand">
                    <Input id="sp-brand" name="brand" required maxLength={80} value={brand} onChange={(e) => setBrand(e.target.value)} />
                  </Field>
                  <Field label="Category" htmlFor="sp-cat" hint="Used for one-brand-per-category.">
                    <Input id="sp-cat" name="category" maxLength={60} defaultValue={sponsor?.category ?? ""} placeholder="e.g. Cement" />
                  </Field>
                </div>
                <div className={cn("grid gap-4", showImage && "sm:grid-cols-2")}>
                  <ImageField
                    label="Logo"
                    hint="PNG, JPG, WebP or SVG, under 900 KB. Shows about 24 px tall."
                    preview={logoPreview}
                    onPick={(f) => {
                      setLogo(f);
                      setRemoveLogo(false);
                    }}
                    onRemove={() => {
                      setLogo(null);
                      setRemoveLogo(true);
                    }}
                  />
                  {showImage ? (
                    <ImageField
                      label="Photo"
                      hint="Landscape, under 900 KB. Dashboard card only."
                      preview={imagePreview}
                      onPick={(f) => {
                        setImage(f);
                        setRemoveImage(false);
                      }}
                      onRemove={() => {
                        setImage(null);
                        setRemoveImage(true);
                      }}
                    />
                  ) : null}
                </div>
              </div>

              <div className={section}>
                <p className={sectionTitle}>Message</p>
                <Field label="Headline" htmlFor="sp-head" count={`${headline.length}/120`} hint="One line. No claims about a project, no “recommended by BuildView”.">
                  <Input id="sp-head" name="headline" required maxLength={120} value={headline} onChange={(e) => setHeadline(e.target.value)} />
                </Field>
                {slot.tier !== 2 ? (
                  <Field label="Extra line (optional)" htmlFor="sp-body" count={`${body.length}/240`}>
                    <Textarea id="sp-body" name="body" maxLength={240} rows={2} value={body} onChange={(e) => setBody(e.target.value)} />
                  </Field>
                ) : null}
                <div className="grid gap-4 sm:grid-cols-[1fr_11rem]">
                  <Field label="Link" htmlFor="sp-link">
                    <Input id="sp-link" name="link_url" type="url" maxLength={500} placeholder="https://" value={link} onChange={(e) => setLink(e.target.value)} />
                  </Field>
                  <Field label="Button text" htmlFor="sp-cta">
                    <Input id="sp-cta" name="cta_label" maxLength={30} placeholder="Learn more" value={cta} onChange={(e) => setCta(e.target.value)} />
                  </Field>
                </div>
              </div>

              <div className={section}>
                <p className={sectionTitle}>Booking</p>
                <div className="grid gap-4 sm:grid-cols-3">
                  <Field label="Starts" htmlFor="sp-start">
                    <Input id="sp-start" name="starts_on" type="date" defaultValue={sponsor?.starts_on ?? ""} />
                  </Field>
                  <Field label="Ends" htmlFor="sp-end">
                    <Input id="sp-end" name="ends_on" type="date" defaultValue={sponsor?.ends_on ?? ""} />
                  </Field>
                  <Field label="Price / month (₹)" htmlFor="sp-price" hint={`List ${formatCurrency(slot.list_price)}`}>
                    <Input id="sp-price" name="monthly_price" inputMode="numeric" defaultValue={sponsor?.monthly_price ?? slot.list_price} />
                  </Field>
                </div>
                <fieldset className="space-y-2">
                  <legend className="text-sm font-medium">Status</legend>
                  <div role="radiogroup" className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                    {(Object.keys(STATUS_TEXT) as SponsorStatus[]).map((k) => (
                      <button
                        key={k}
                        type="button"
                        role="radio"
                        aria-checked={status === k}
                        onClick={() => setStatus(k)}
                        className={cn(
                          "min-h-10 rounded-lg border px-3 text-sm font-medium transition-colors",
                          status === k
                            ? "border-slate-900 bg-slate-900 text-white dark:border-white dark:bg-white dark:text-slate-900"
                            : "border-slate-200 text-slate-700 hover:border-slate-300 dark:border-slate-700 dark:text-slate-300"
                        )}
                      >
                        {STATUS_TEXT[k]}
                      </button>
                    ))}
                  </div>
                  <p className="text-xs text-slate-500">Only one sponsor per slot can be Live. Others wait on the waiting list.</p>
                </fieldset>
                <Field label="Notes (staff only)" htmlFor="sp-notes">
                  <Textarea id="sp-notes" name="notes" rows={2} maxLength={1000} defaultValue={sponsor?.notes ?? ""} placeholder="Contact, invoice terms, creative approval" />
                </Field>
              </div>
            </div>

            {/* Preview */}
            <aside className="space-y-3 lg:sticky lg:top-0 lg:self-start">
              <p className="text-sm font-semibold text-slate-900 dark:text-white">Preview</p>
              <div className="rounded-xl bg-slate-100 p-3 dark:bg-slate-800/60">
                <PartnerSpot
                  variant={slot.key === "dashboard_home" ? "card" : slot.key === "compare" ? "band" : "line"}
                  ad={{
                    id: "preview",
                    slot: slot.key,
                    brand: brand || "Brand",
                    headline: headline || "Your headline appears here",
                    body: slot.tier !== 2 ? body || null : null,
                    ctaLabel: cta || null,
                    href: link ? "#" : null,
                    logoUrl: logoPreview,
                    imageUrl: showImage ? imagePreview : null,
                  }}
                />
              </div>
              <div className="rounded-xl border border-slate-200 p-3 text-xs leading-relaxed text-slate-500 dark:border-slate-800">
                <p className="font-medium text-slate-700 dark:text-slate-300">Where it shows</p>
                <p className="mt-1">{slot.place}</p>
                {slot.tier === 2 && slot.stage_keywords.length ? (
                  <p className="mt-2">
                    Matches stages containing: <span className="text-slate-700 dark:text-slate-300">{slot.stage_keywords.join(", ")}</span>
                  </p>
                ) : null}
              </div>
            </aside>
          </div>

          <div className="flex shrink-0 flex-col gap-3 border-t border-slate-100 bg-white px-6 py-4 sm:flex-row sm:items-center sm:justify-between dark:border-slate-800 dark:bg-slate-950">
            {error ? (
              <p role="alert" className="flex items-start gap-2 text-sm text-red-700 dark:text-red-300">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
                {error}
              </p>
            ) : (
              <span />
            )}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" className="min-h-10" onClick={onClose} disabled={busy}>
                Cancel
              </Button>
              <Button type="submit" className="ops-btn-primary min-h-10" disabled={busy}>
                {busy ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" aria-hidden /> : null}
                {sponsor ? "Save changes" : "Add sponsor"}
              </Button>
            </div>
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
        <div className="flex h-16 w-28 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-dashed border-slate-300 bg-slate-50 dark:border-slate-700 dark:bg-slate-800">
          {preview ? <img src={preview} alt="" className="max-h-14 max-w-[104px] object-contain" /> : <ImagePlus className="h-5 w-5 text-slate-400" aria-hidden />}
        </div>
        <div className="space-y-1.5">
          <div className="flex items-center gap-2">
            <label className="inline-flex min-h-9 cursor-pointer items-center rounded-lg border border-slate-200 px-3 text-sm font-medium hover:bg-slate-50 focus-within:ring-2 focus-within:ring-[#4d7c0f] dark:border-slate-700 dark:hover:bg-slate-800">
              {preview ? "Replace" : "Upload"}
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
              <button type="button" onClick={onRemove} className="min-h-9 rounded-lg px-2 text-sm text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40">
                Remove
              </button>
            ) : null}
          </div>
          <p className="text-xs text-slate-500">{hint}</p>
        </div>
      </div>
    </div>
  );
}
