"use client";

import { useEffect, useState, useTransition } from "react";
import { AlertTriangle, ArrowRight, CalendarCheck, RefreshCw, Sparkles } from "lucide-react";
import { cn } from "@/lib/utils";
import { getAiSiteSummary, type AiSiteSummary } from "@/lib/actions/site-summary";
import type { SiteSummary, SiteSummaryItem, SiteSummaryTone } from "@/lib/summary/site-summary";

const TONE: Record<SiteSummaryTone, string> = {
  ahead: "bg-emerald-100 text-emerald-900 dark:bg-emerald-900/40 dark:text-emerald-100",
  on_track: "bg-lime-100 text-lime-900 dark:bg-lime-900/40 dark:text-lime-100",
  behind: "bg-red-100 text-red-900 dark:bg-red-900/40 dark:text-red-100",
  unplanned: "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200",
  none: "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200",
};

function Section({
  title,
  icon: Icon,
  items,
  empty,
}: {
  title: string;
  icon: typeof AlertTriangle;
  items: SiteSummaryItem[];
  empty: string;
}) {
  return (
    <section aria-label={title} className="min-w-0">
      <h4 className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
        <Icon className="h-3.5 w-3.5" aria-hidden />
        {title}
      </h4>
      {items.length === 0 ? (
        <p className="text-sm text-slate-400">{empty}</p>
      ) : (
        <ul className="space-y-2">
          {items.map((item, i) => (
            <li key={`${title}-${i}`} className="flex gap-2 text-sm leading-snug text-slate-700 dark:text-slate-200">
              <span
                aria-hidden
                className={cn(
                  "mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full",
                  item.level === "high" ? "bg-red-500" : item.level === "medium" ? "bg-amber-500" : "bg-slate-300 dark:bg-slate-600"
                )}
              />
              <span>
                {item.level === "high" ? <span className="sr-only">Urgent: </span> : null}
                {item.text}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

const timeLabel = (iso: string) => {
  const d = new Date(iso);
  const today = new Date().toDateString() === d.toDateString();
  return d.toLocaleString("en-IN", today ? { hour: "numeric", minute: "2-digit" } : { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
};

/**
 * "This week on site": status, this week's work, what to watch, what's next.
 * Shows the rule-based summary at once; with a projectId it then asks the
 * server for the AI-written version (cached daily) and shows that instead.
 */
export function SiteSummaryPanel({ summary, projectId }: { summary: SiteSummary; projectId?: string }) {
  const [ai, setAi] = useState<AiSiteSummary | null>(null);
  const [aiOn, setAiOn] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [refreshing, startRefresh] = useTransition();

  useEffect(() => {
    if (!projectId) return;
    let alive = true;
    getAiSiteSummary({ projectId })
      .then((res) => {
        if (!alive) return;
        if (res.ok) {
          setAi(res.data);
          setAiOn(true);
        } else if (res.reason === "error") setAiOn(true);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [projectId]);

  const refresh = () => {
    if (!projectId) return;
    setNote(null);
    startRefresh(async () => {
      const res = await getAiSiteSummary({ projectId, refresh: true }).catch(() => null);
      if (res?.ok) {
        if (ai && res.data.createdAt === ai.createdAt) setNote("Already up to date.");
        setAi(res.data);
      } else setNote(res?.error ?? "Could not refresh. Showing the site data summary.");
    });
  };

  const shown = ai ?? summary;

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900/60 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">This week on site</h3>
        {summary.status ? (
          <span className={cn("rounded-full px-2.5 py-0.5 text-xs font-semibold", TONE[summary.status.tone])}>{summary.status.label}</span>
        ) : null}
      </div>
      <p className="mt-1.5 text-[15px] leading-relaxed text-slate-700 dark:text-slate-200" aria-live="polite">
        {shown.headline}
      </p>
      <div className="mt-4 grid gap-5 border-t border-slate-100 pt-4 dark:border-slate-800 md:grid-cols-3">
        <Section title="This week" icon={CalendarCheck} items={shown.thisWeek} empty="Nothing recorded in the last 7 days." />
        <Section title="Watch out" icon={AlertTriangle} items={shown.watchOut} empty="Nothing behind plan and no urgent issues." />
        <Section title="Next up" icon={ArrowRight} items={shown.nextUp} empty="Nothing waiting." />
      </div>
      {aiOn ? (
        <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-slate-100 pt-3 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
          <span className="inline-flex items-center gap-1">
            <Sparkles className="h-3.5 w-3.5" aria-hidden />
            {ai
              ? `Written by AI from site data · ${timeLabel(ai.createdAt)}${ai.stale ? " · new site data since" : ""}`
              : "From site data (AI summary unavailable)"}
          </span>
          <button
            type="button"
            onClick={refresh}
            disabled={refreshing}
            className="inline-flex min-h-8 items-center gap-1 rounded-md px-2 font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-60 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white"
          >
            <RefreshCw className={cn("h-3.5 w-3.5", refreshing && "animate-spin")} aria-hidden />
            {refreshing ? "Writing…" : "Refresh"}
          </button>
          {note ? <span role="status">{note}</span> : null}
        </div>
      ) : null}
    </div>
  );
}
