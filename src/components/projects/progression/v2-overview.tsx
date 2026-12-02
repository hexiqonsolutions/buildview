"use client";

import { useEffect, useMemo, useState } from "react";
import { ArrowRight, Check, CircleDot, Clock, Layers } from "lucide-react";
import { getChecklist, getChecklistOverview, type ChecklistOverview, type ChecklistView } from "@/lib/actions/checklist";
import { cn } from "@/lib/utils";

const pct = (n: number | null | undefined) => `${Math.round(n ?? 0)}%`;

const STAGE_HINT: Record<string, string> = {
  structure: "Slab cycle per floor",
  finishing: "Inside works per floor",
  outside: "Façade, external plaster, waterproofing",
  site: "Compound, roads, utilities",
};

/**
 * Overview for Progression v2 projects: project %, the four parts
 * (Structure, Finishing, Outside, Site), floor % and one floor's phases.
 */
export function V2ProgressOverview({ projectId, onOpen }: { projectId: string; onOpen: (floorId?: string) => void }) {
  const [overview, setOverview] = useState<ChecklistOverview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [floorId, setFloorId] = useState<string | null>(null);
  const [floorView, setFloorView] = useState<ChecklistView | null>(null);
  const [loadingFloor, setLoadingFloor] = useState(false);

  useEffect(() => {
    let cancelled = false;
    getChecklistOverview(projectId).then((r) => {
      if (cancelled) return;
      if (!r.ok) {
        setError(r.error);
        return;
      }
      setOverview(r.data);
      setFloorId(r.data.floors.find((f) => f.percent > 0 && f.percent < 100)?.id ?? r.data.floors[0]?.id ?? null);
    });
    return () => {
      cancelled = true;
    };
  }, [projectId]);

  useEffect(() => {
    if (!floorId) return;
    let cancelled = false;
    setLoadingFloor(true);
    getChecklist({ projectId, scope: { kind: "floor", floorId } }).then((r) => {
      if (cancelled) return;
      setLoadingFloor(false);
      if (r.ok) setFloorView(r.data);
    });
    return () => {
      cancelled = true;
    };
  }, [projectId, floorId]);

  const byBuilding = useMemo(() => {
    const groups = new Map<string, NonNullable<typeof overview>["floors"]>();
    for (const f of overview?.floors ?? []) groups.set(f.buildingName, [...(groups.get(f.buildingName) ?? []), f]);
    return [...groups.entries()];
  }, [overview]);

  if (error) return <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</p>;
  if (!overview) return <div className="h-48 animate-pulse rounded-2xl bg-slate-100 dark:bg-slate-800" />;

  const totals = overview.stages.reduce(
    (acc, st) => ({ done: acc.done + st.done, doing: acc.doing + st.inProgress, total: acc.total + st.total }),
    { done: 0, doing: 0, total: 0 }
  );
  const floor = overview.floors.find((f) => f.id === floorId) ?? null;
  const ring = 2 * Math.PI * 42;

  return (
    <section aria-label="Progress overview" className="space-y-4">
      {/* Project % and counts */}
      <div className="flex flex-wrap items-center gap-4 rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900/60">
        <div className="relative h-20 w-20 shrink-0">
          <svg viewBox="0 0 100 100" className="h-full w-full -rotate-90" aria-hidden>
            <circle cx="50" cy="50" r="42" fill="none" strokeWidth="10" className="stroke-slate-200 dark:stroke-slate-800" />
            <circle
              cx="50"
              cy="50"
              r="42"
              fill="none"
              strokeWidth="10"
              strokeLinecap="round"
              strokeDasharray={ring}
              strokeDashoffset={ring - (Math.min(100, overview.percent) / 100) * ring}
              className="stroke-[#76b82d]"
            />
          </svg>
          <span className="absolute inset-0 flex items-center justify-center font-display text-lg font-bold tabular-nums text-slate-900 dark:text-white">
            {pct(overview.percent)}
          </span>
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-400">Overall progress</p>
          <p className="mt-0.5 text-sm text-slate-700 dark:text-slate-300">
            Inside {pct(overview.parts.inside)} · Outside {pct(overview.parts.outside)} · Site {pct(overview.parts.site)}
          </p>
          <p className="text-xs text-slate-500">
            Weighted Inside {overview.split.inside}% · Outside {overview.split.outside}% · Site {overview.split.site}%
          </p>
        </div>
        <dl className="grid grid-cols-3 gap-3 text-center">
          {(
            [
              ["Done", totals.done, Check, "text-emerald-700 dark:text-emerald-300"],
              ["In progress", totals.doing, Clock, "text-sky-700 dark:text-sky-300"],
              ["To do", Math.max(0, totals.total - totals.done - totals.doing), CircleDot, "text-slate-600 dark:text-slate-300"],
            ] as const
          ).map(([label, value, Icon, tone]) => (
            <div key={label} className="min-w-[72px]">
              <dt className="flex items-center justify-center gap-1 text-[11px] text-slate-500">
                <Icon className={cn("h-3.5 w-3.5", tone)} aria-hidden />
                {label}
              </dt>
              <dd className="font-display text-xl font-bold tabular-nums text-slate-900 dark:text-white">{value}</dd>
            </div>
          ))}
        </dl>
      </div>

      {/* Project stages */}
      <div>
        <div className="mb-2 flex items-center justify-between">
          <h4 className="font-display text-sm font-semibold text-slate-900 dark:text-white">Project Stages</h4>
          <button
            type="button"
            onClick={() => onOpen(floorId ?? undefined)}
            className="inline-flex min-h-9 cursor-pointer items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-900 dark:hover:text-white"
          >
            Open checklist <ArrowRight className="h-3.5 w-3.5" aria-hidden />
          </button>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4 [&>*]:min-w-0">
          {overview.stages.map((st) => {
            const status =
              st.total === 0
                ? { label: "No checklist", tone: "text-slate-400" }
                : st.percent >= 100
                  ? { label: "Completed", tone: "text-emerald-600 dark:text-emerald-300" }
                  : st.done === 0 && st.inProgress === 0
                    ? { label: "Not started", tone: "text-slate-400" }
                    : { label: "In progress", tone: "text-sky-600 dark:text-sky-300" };
            return (
              <div key={st.key} className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900/60">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium text-slate-900 dark:text-white">{st.label}</span>
                  <span className="font-display text-sm font-bold tabular-nums text-slate-900 dark:text-white">{pct(st.percent)}</span>
                </div>
                <p className="text-[11px] text-slate-500">{STAGE_HINT[st.key]}</p>
                <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-200/70 dark:bg-slate-800">
                  <div className="h-full rounded-full bg-[#4d7c0f] transition-all duration-500" style={{ width: `${Math.min(100, st.percent)}%` }} />
                </div>
                <p className="mt-2 text-xs tabular-nums text-slate-500">
                  {st.done} / {st.total} steps
                  {st.inProgress > 0 ? ` · ${st.inProgress} in progress` : ""}
                </p>
                <p className={cn("mt-1 text-xs font-medium", status.tone)}>{status.label}</p>
              </div>
            );
          })}
        </div>
      </div>

      {/* Floors + selected floor's phases */}
      {overview.floors.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500 dark:border-slate-700">
          <Layers className="mx-auto mb-2 h-6 w-6 text-slate-300" aria-hidden />
          No floors yet.
        </div>
      ) : (
        <div className="grid gap-3 lg:grid-cols-2 [&>*]:min-w-0">
          <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900/60">
            <h4 className="mb-3 font-display text-sm font-semibold text-slate-900 dark:text-white">Floor Progress</h4>
            <div className="space-y-3">
              {byBuilding.map(([building, floors]) => (
                <div key={building}>
                  <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-400">{building}</p>
                  <div className="grid grid-cols-4 gap-1 min-[480px]:grid-cols-5 sm:grid-cols-6">
                    {floors.map((f) => {
                      const active = f.id === floorId;
                      const name = f.label.split(" · ").slice(1).join(" · ") || f.label;
                      return (
                        <button
                          key={f.id}
                          type="button"
                          onClick={() => setFloorId(f.id)}
                          aria-pressed={active}
                          title={f.label}
                          className={cn(
                            "min-h-11 cursor-pointer rounded-lg border px-1.5 py-1 text-center transition-colors",
                            active
                              ? "border-slate-900 bg-slate-900 text-white dark:border-white dark:bg-white dark:text-slate-900"
                              : "border-slate-200 bg-white hover:border-slate-300 dark:border-slate-700 dark:bg-slate-950"
                          )}
                        >
                          <span className="block truncate text-[11px] font-medium leading-tight">{name.replace(/^Floor\s*/i, "F")}</span>
                          <span
                            className={cn(
                              "block text-[10px] font-semibold tabular-nums leading-tight",
                              active ? "" : f.percent >= 100 ? "text-emerald-600 dark:text-emerald-300" : f.percent > 0 ? "text-slate-600 dark:text-slate-300" : "text-slate-400"
                            )}
                          >
                            {pct(f.percent)}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900/60">
            <div className="mb-3 flex items-baseline justify-between gap-2">
              <h4 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                Phases · {floor?.label ?? "Floor"}
              </h4>
              <span className="text-sm font-semibold tabular-nums text-slate-900 dark:text-white">{pct(floor?.percent)}</span>
            </div>
            {loadingFloor && !floorView ? (
              <div className="h-32 animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800" />
            ) : !floorView || floorView.phases.length === 0 ? (
              <p className="text-sm text-slate-500">No checklist on this floor yet.</p>
            ) : (
              <ul className={cn("space-y-2", loadingFloor && "opacity-60")}>
                {floorView.phases.map((ph, i) => {
                  const first = i === 0 || floorView.phases[i - 1].key.split(":")[0] !== ph.key.split(":")[0];
                  const list = floorView.lists.find((l) => l.progressionId === ph.progressionId);
                  return (
                    <li key={ph.key}>
                      {first ? (
                        <p className="mb-1 mt-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-400 first:mt-0">
                          {list?.name ?? (ph.key.startsWith("pre_slab") ? "Structure" : "Finishing")}
                        </p>
                      ) : null}
                      <div className="flex items-center gap-3 text-sm">
                        <span className="min-w-0 flex-1 truncate text-slate-700 dark:text-slate-300" title={ph.name}>
                          {ph.name}
                        </span>
                        <span className="h-1.5 w-24 shrink-0 overflow-hidden rounded-full bg-slate-200/70 sm:w-32 dark:bg-slate-800">
                          <span className="block h-full rounded-full bg-[#4d7c0f]" style={{ width: `${Math.min(100, ph.percent ?? 0)}%` }} />
                        </span>
                        <span className="w-10 shrink-0 text-right text-xs font-semibold tabular-nums text-slate-900 dark:text-white">
                          {ph.percent == null ? "N/A" : pct(ph.percent)}
                        </span>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
