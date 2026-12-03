"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  CalendarDays,
  Camera,
  Check,
  ChevronDown,
  ChevronRight,
  Circle,
  CircleDot,
  Image as ImageIcon,
  Loader2,
  MoreVertical,
  Search,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  checklistStepAction,
  getChecklist,
  getChecklistOverview,
  getStepPhotos,
  setChecklistStepNa,
  setChecklistEvidence,
  setPhaseSchedule,
  setStepFace,
  setFacesBulk,
  type ChecklistFacade,
  updateChecklistStep,
  verifyChecklistStep,
  type ChecklistPhase,
  type ChecklistScan,
  type ChecklistOverview,
  type ChecklistScope,
  type ChecklistStep,
  type ChecklistView,
  type StepPhoto,
} from "@/lib/actions/checklist";
import { uploadStepPhoto } from "@/lib/progression/photo-upload";
import { EditStepsDialog } from "@/components/projects/progression/edit-steps-dialog";
import { EditLevelsDialog } from "@/components/projects/progression/edit-levels-dialog";
import { LEVEL_TYPE_LABELS } from "@/lib/progression/levels";
import { cn, formatDate } from "@/lib/utils";
import { FACES, FACE_LABELS, type Face } from "@/lib/progression/faces";

type Tab = "inside" | "outside" | "site";
type PendingAction = { step: ChecklistStep; action: "start" | "done" };

const pct = (v: number | null | undefined) => (v == null ? "—" : `${Math.round(v)}%`);

function ago(iso: string | null): string {
  if (!iso) return "";
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  return formatDate(iso);
}

/**
 * Progression v2, the simple screen: pick a floor (Inside), a building
 * (Outside) or Site works; one big button per step (Start → Done), optional
 * photo on each, everything else in the ⋯ menu.
 */
export function SimpleChecklist({ projectId, onChanged }: { projectId: string; onChanged?: () => void }) {
  const [overview, setOverview] = useState<ChecklistOverview | null>(null);
  const [tab, setTab] = useState<Tab>("inside");
  const [floorId, setFloorId] = useState<string | null>(null);
  const [buildingId, setBuildingId] = useState<string | null>(null);
  /** Outside: one floor's list, or null for the whole building. */
  const [outsideFloorId, setOutsideFloorId] = useState<string | null>(null);
  const [markMany, setMarkMany] = useState(false);
  const [view, setView] = useState<ChecklistView | null>(null);
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [busy] = useState<string | null>(null);
  const [toast, setToast] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [pending, setPending] = useState<PendingAction | null>(null);
  const [photosFor, setPhotosFor] = useState<ChecklistStep | null>(null);
  const [picker, setPicker] = useState(false);
  const [editing, setEditing] = useState(false);
  const [editingLevels, setEditingLevels] = useState(false);
  const [filter, setFilter] = useState<Filter>("all");
  const [expanded, setExpanded] = useState<string | null>(null);
  const [planning, setPlanning] = useState<PlanTarget | null>(null);

  const scope: ChecklistScope | null = useMemo(() => {
    if (tab === "site") return { kind: "site" };
    if (tab === "outside") {
      if (outsideFloorId) return { kind: "outside_floor", floorId: outsideFloorId };
      return buildingId ? { kind: "building", buildingId } : null;
    }
    return floorId ? { kind: "floor", floorId } : null;
  }, [tab, floorId, buildingId, outsideFloorId]);

  const loadOverview = useCallback(async () => {
    const r = await getChecklistOverview(projectId);
    if (r.ok) {
      setOverview(r.data);
      setFloorId((cur) => cur ?? r.data.floors.find((f) => f.percent > 0 && f.percent < 100)?.id ?? r.data.floors[0]?.id ?? null);
      setBuildingId((cur) => cur ?? r.data.buildings[0]?.id ?? null);
    } else setToast({ kind: "error", text: r.error });
  }, [projectId]);

  // Lists already opened, by place: tab switches show them instantly, then refresh quietly.
  const cacheRef = useRef(new Map<string, ChecklistView>());
  const scopeKey = (sc: ChecklistScope) =>
    sc.kind === "floor" ? `f:${sc.floorId}` : sc.kind === "outside_floor" ? `o:${sc.floorId}` : sc.kind === "building" ? `b:${sc.buildingId}` : "site";
  const currentKey = scope ? scopeKey(scope) : null;
  const currentKeyRef = useRef<string | null>(null);
  currentKeyRef.current = currentKey;

  const fetchList = useCallback(
    async (sc: ChecklistScope): Promise<ChecklistView | null> => {
      const r = await getChecklist({ projectId, scope: sc });
      if (!r.ok) {
        if (currentKeyRef.current === scopeKey(sc)) setToast({ kind: "error", text: r.error });
        return null;
      }
      cacheRef.current.set(scopeKey(sc), r.data);
      return r.data;
    },
    [projectId]
  );

  const showList = useCallback((data: ChecklistView, openNext: boolean) => {
    setView(data);
    if (openNext) {
      const nextPhase = data.phases.find((p) => p.steps.some((s) => s.id === data.nextStepId));
      setOpen(new Set(nextPhase ? [nextPhase.key] : []));
    }
  }, []);

  const loadList = useCallback(async () => {
    if (!scope) return;
    const key = scopeKey(scope);
    const cached = cacheRef.current.get(key);
    if (cached) showList(cached, true);
    else setLoading(true);
    const fresh = await fetchList(scope);
    if (currentKeyRef.current !== key) return;
    setLoading(false);
    if (fresh) showList(fresh, !cached);
  }, [scope, fetchList, showList]);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);
  useEffect(() => {
    void loadList();
  }, [loadList]);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(t);
  }, [toast]);

  // Preload the other tabs once the first list is shown, so switching is instant.
  const preloaded = useRef(false);
  useEffect(() => {
    if (preloaded.current || !overview || !view) return;
    preloaded.current = true;
    const targets: ChecklistScope[] = [{ kind: "site" }];
    if (buildingId) targets.unshift({ kind: "building", buildingId });
    const t = setTimeout(async () => {
      for (const sc of targets) if (!cacheRef.current.has(scopeKey(sc))) await fetchList(sc);
    }, 400);
    return () => clearTimeout(t);
  }, [overview, view, buildingId, fetchList]);

  // Totals (header %, other floors) and the page above refresh shortly after
  // the last change, not after every tap.
  const settleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const settle = useCallback(() => {
    if (settleTimer.current) clearTimeout(settleTimer.current);
    settleTimer.current = setTimeout(() => {
      void loadOverview();
      onChanged?.();
    }, 2500);
  }, [loadOverview, onChanged]);
  useEffect(() => () => {
    if (settleTimer.current) clearTimeout(settleTimer.current);
  }, []);

  const refresh = useCallback(async () => {
    if (scope) cacheRef.current.delete(scopeKey(scope));
    await loadList();
    settle();
  }, [loadList, settle, scope]);

  /** Update one step on screen right away (the server confirms after). */
  function patchStep(stepId: string, patch: Partial<ChecklistStep>) {
    setView((v) => {
      if (!v) return v;
      const next = { ...v, phases: v.phases.map((p) => ({ ...p, steps: p.steps.map((st) => (st.id === stepId ? { ...st, ...patch } : st)) })) };
      if (currentKey) cacheRef.current.set(currentKey, next);
      return next;
    });
  }

  async function runAction(step: ChecklistStep, action: "start" | "done" | "undo", photo?: File | null) {
    const now = new Date().toISOString();
    const before = { status: step.status, startedAt: step.startedAt, endedAt: step.endedAt };
    patchStep(
      step.id,
      action === "start"
        ? { status: "in_progress", startedAt: now }
        : action === "done"
          ? { status: "completed", endedAt: now, startedAt: step.startedAt ?? now }
          : step.status === "completed"
            ? { status: "in_progress", endedAt: null }
            : { status: "pending", startedAt: null }
    );
    setToast({ kind: "ok", text: `${action === "start" ? "Started" : action === "done" ? "Done" : "Undone"}: ${step.title}${photo ? " · photo uploading…" : ""}` });
    const r = await checklistStepAction({ projectId, stepId: step.id, action });
    if (!r.ok) {
      patchStep(step.id, before);
      setToast({ kind: "error", text: r.error });
      return;
    }
    void refresh();
    if (photo && action !== "undo") {
      try {
        await uploadStepPhoto(projectId, step.id, action === "start" ? "start" : "end", photo);
        setToast({ kind: "ok", text: `Photo saved: ${step.title}` });
        void refresh();
      } catch (err) {
        setToast({ kind: "error", text: err instanceof Error ? err.message : "Photo upload failed." });
      }
    }
  }

  /** Tick one face of a per-floor outside step (done / N/A / clear). */
  async function setFace(step: ChecklistStep, face: Face, state: "done" | "na" | "clear") {
    if (!step.faces) return;
    const before = { faces: step.faces, status: step.status };
    patchStep(step.id, { faces: { ...step.faces, [face]: state === "clear" ? null : state } });
    const r = await setStepFace({ projectId, stepId: step.id, face, state });
    if (!r.ok) {
      patchStep(step.id, before);
      setToast({ kind: "error", text: r.error });
      return;
    }
    patchStep(step.id, { status: r.data.status });
    void refresh();
  }

  async function toggleNa(step: ChecklistStep) {
    patchStep(step.id, { na: !step.na });
    const r = await setChecklistStepNa({ projectId, stepId: step.id, na: !step.na });
    if (!r.ok) {
      patchStep(step.id, { na: step.na });
      setToast({ kind: "error", text: r.error });
    } else void refresh();
  }

  if (!overview) {
    return <div className="h-48 animate-pulse rounded-2xl bg-slate-100 dark:bg-slate-800" aria-label="Loading checklist" />;
  }

  const floor = overview.floors.find((f) => f.id === floorId);
  const building = overview.buildings.find((b) => b.id === buildingId);
  const outsideFloor = overview.outsideFloors.find((f) => f.id === outsideFloorId);
  const placeLabel =
    tab === "inside"
      ? (floor?.label ?? "Pick a floor")
      : tab === "outside"
        ? `${building?.name ?? "Pick a building"} · ${outsideFloor ? outsideFloor.name : "Whole building"} · Outside`
        : "Site works";
  const allSteps = view?.phases.flatMap((p) => p.steps) ?? [];
  const next = allSteps.find((s) => s.id === view?.nextStepId) ?? null;
  const canEdit = overview.canEdit;

  return (
    <section aria-label="Checklist" className="mx-auto max-w-2xl space-y-3">
      {/* Header: where you are + % */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => tab !== "site" && setPicker(true)}
            className="flex min-h-11 min-w-0 items-center gap-1.5 text-left"
            aria-haspopup={tab !== "site" ? "dialog" : undefined}
          >
            <span className="truncate font-display text-lg font-semibold text-slate-900 dark:text-white">{placeLabel}</span>
            {tab !== "site" ? <ChevronDown className="h-5 w-5 shrink-0 text-slate-500" aria-hidden /> : null}
          </button>
          <span className="font-display text-2xl font-bold tabular-nums text-slate-900 dark:text-white">{pct(view?.percent ?? 0)}</span>
        </div>
        <div role="tablist" aria-label="Checklist part" className="mt-3 grid grid-cols-3 gap-1 rounded-xl bg-slate-100 p-1 dark:bg-slate-800">
          {(
            [
              ["inside", "Inside", overview.parts.inside],
              ["outside", "Outside", overview.parts.outside],
              ["site", "Site", overview.parts.site],
            ] as const
          ).map(([key, label, value]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={tab === key}
              onClick={() => setTab(key)}
              className={cn(
                "min-h-11 rounded-lg px-2 text-sm font-medium transition-colors",
                tab === key ? "bg-white text-slate-900 shadow-sm dark:bg-slate-950 dark:text-white" : "text-slate-600 dark:text-slate-300"
              )}
            >
              {label} <span className="tabular-nums text-slate-500">{pct(value)}</span>
            </button>
          ))}
        </div>
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-slate-500">
            Project {pct(overview.percent)} = Inside {overview.split.inside}% · Outside {overview.split.outside}% · Site {overview.split.site}%
          </p>
          {overview.canManage ? (
            <div className="flex items-center gap-1">
              <button type="button" onClick={() => setEditingLevels(true)} className="min-h-9 rounded-md px-2 text-sm font-medium text-slate-700 underline-offset-2 hover:underline dark:text-slate-200">
                Edit levels
              </button>
              {view && view.lists.length > 0 ? (
                <button type="button" onClick={() => setEditing(true)} className="min-h-9 rounded-md px-2 text-sm font-medium text-slate-700 underline-offset-2 hover:underline dark:text-slate-200">
                  Edit steps
                </button>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>


      {tab === "outside" && outsideFloor ? (
        <button
          type="button"
          onClick={() => setOutsideFloorId(null)}
          className="flex min-h-11 items-center gap-1 rounded-md px-1 text-sm font-medium text-slate-700 underline-offset-2 hover:underline dark:text-slate-200"
        >
          <ChevronRight className="h-4 w-4 rotate-180" aria-hidden /> Whole building and all floors
        </button>
      ) : null}

      {tab === "outside" && !outsideFloorId && view?.facade && view.facade.floors.length > 0 ? (
        <FacadeOverview facade={view.facade} canEdit={canEdit} onOpenFloor={(id) => setOutsideFloorId(id)} onMarkMany={() => setMarkMany(true)} />
      ) : null}

      {/* Next up */}
      {next && canEdit ? (
        <div className="rounded-2xl border-2 border-[#4d7c0f]/30 bg-[#4d7c0f]/5 p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-[#3f5d12] dark:text-lime-300">Next up</p>
          <p className="mt-1 text-base font-medium text-slate-900 dark:text-white">{next.title}</p>
          {next.status === "in_progress" ? (
            <p className="text-sm text-slate-600 dark:text-slate-300">
              Started {ago(next.startedAt)}
              {next.startedBy ? ` · ${next.startedBy}` : ""}
            </p>
          ) : null}
          <Button
            type="button"
            className="mt-3 h-12 w-full bg-[#4d7c0f] text-base text-white hover:bg-[#3f6a0c]"
            disabled={busy === next.id}
            onClick={() => setPending({ step: next, action: next.status === "in_progress" ? "done" : "start" })}
          >
            {busy === next.id ? <Loader2 className="animate-spin" aria-hidden /> : <Camera aria-hidden />}
            {next.status === "in_progress" ? "Mark done" : "Start"}
          </Button>
        </div>
      ) : null}

      {/* Filter */}
      {view && view.phases.length > 0 ? (
        <div role="radiogroup" aria-label="Show steps" className="flex gap-1.5 overflow-x-auto pb-1">
          {FILTERS.map((f) => (
            <button
              key={f.key}
              type="button"
              role="radio"
              aria-checked={filter === f.key}
              onClick={() => setFilter(f.key)}
              className={cn(
                "min-h-9 shrink-0 rounded-full border px-3 text-sm font-medium",
                filter === f.key ? "border-slate-900 bg-slate-900 text-white dark:border-white dark:bg-white dark:text-slate-900" : "border-slate-200 text-slate-700 dark:border-slate-700 dark:text-slate-300"
              )}
            >
              {f.label}
            </button>
          ))}
        </div>
      ) : null}

      {/* Phases */}
      {loading && !view ? (
        <div className="flex h-32 items-center justify-center text-sm text-slate-500">
          <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> Loading…
        </div>
      ) : !view || view.phases.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500 dark:border-slate-700">
          No checklist here yet.
        </p>
      ) : (
        <ul className="space-y-2">
          {view.phases.map((phase) => {
            const shown = phase.steps.filter((s) => matchesFilter(s, filter));
            if (filter !== "all" && shown.length === 0) return null;
            const isOpen = filter !== "all" || open.has(phase.key);
            const done = phase.percent != null && phase.percent >= 100;
            return (
              <li key={phase.key} className="overflow-hidden rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
                <button
                  type="button"
                  aria-expanded={isOpen}
                  onClick={() =>
                    setOpen((prev) => {
                      const n = new Set(prev);
                      if (n.has(phase.key)) n.delete(phase.key);
                      else n.add(phase.key);
                      return n;
                    })
                  }
                  className="flex min-h-14 w-full items-center gap-3 px-4 py-3 text-left"
                >
                  {done ? (
                    <Check className="h-5 w-5 shrink-0 text-[#4d7c0f]" aria-label="Complete" />
                  ) : (phase.percent ?? 0) > 0 ? (
                    <CircleDot className="h-5 w-5 shrink-0 text-amber-600" aria-label="In progress" />
                  ) : (
                    <Circle className="h-5 w-5 shrink-0 text-slate-400" aria-label="Not started" />
                  )}
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium text-slate-900 dark:text-white">{phase.name}</span>
                    <span className="mt-1 block h-1.5 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                      <span className="block h-full rounded-full bg-[#4d7c0f]" style={{ width: `${Math.min(100, phase.percent ?? 0)}%` }} />
                    </span>
                  </span>
                  <span className="shrink-0 text-sm tabular-nums text-slate-600 dark:text-slate-300">{pct(phase.percent)}</span>
                  {isOpen ? <ChevronDown className="h-4 w-4 text-slate-400" aria-hidden /> : <ChevronRight className="h-4 w-4 text-slate-400" aria-hidden />}
                </button>
                <PhasePlanLine
                  phase={phase}
                  canEdit={canEdit}
                  onPlan={() =>
                    setPlanning({
                      name: phase.name,
                      start: phase.plannedStart,
                      end: phase.plannedEnd,
                      save: (start, end) => setPhaseSchedule({ projectId, progressionId: phase.progressionId, phaseNumber: phase.phaseNumber, start, end }),
                    })
                  }
                />
                {isOpen ? (
                  <ul className="divide-y divide-slate-100 border-t border-slate-100 dark:divide-slate-800 dark:border-slate-800">
                    {shown.map((step) => (
                      <StepRow
                        key={step.id}
                        projectId={projectId}
                        step={step}
                        scans={view.scans}
                        canEdit={canEdit}
                        canVerify={overview.canVerify}
                        busy={busy === step.id}
                        expanded={expanded === step.id}
                        onToggle={() => setExpanded((cur) => (cur === step.id ? null : step.id))}
                        onPrimary={() => setPending({ step, action: step.status === "in_progress" ? "done" : "start" })}
                        onUndo={() => runAction(step, "undo")}
                        onNa={() => toggleNa(step)}
                        onPhotos={() => setPhotosFor(step)}
                        onFace={(face, state) => void setFace(step, face, state)}
                        onChanged={() => void refresh()}
                        onToast={setToast}
                      />
                    ))}
                  </ul>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}

      {toast ? (
        <div
          role={toast.kind === "error" ? "alert" : "status"}
          className={cn(
            "fixed inset-x-4 bottom-4 z-50 mx-auto max-w-md rounded-xl px-4 py-3 text-sm shadow-lg",
            toast.kind === "error" ? "bg-red-600 text-white" : "bg-slate-900 text-white dark:bg-white dark:text-slate-900"
          )}
        >
          {toast.text}
        </div>
      ) : null}

      <PhotoSheet
        pending={pending}
        onClose={() => setPending(null)}
        onConfirm={(photo) => {
          const p = pending;
          setPending(null);
          if (p) void runAction(p.step, p.action, photo);
        }}
      />
      <PhotosDialog projectId={projectId} step={photosFor} onClose={() => setPhotosFor(null)} onAdded={loadList} canEdit={canEdit} />
      {view ? (
        <EditStepsDialog
          projectId={projectId}
          lists={view.lists}
          open={editing}
          onOpenChange={setEditing}
          onSaved={(text) => {
            setToast({ kind: "ok", text });
            void refresh();
          }}
        />
      ) : null}
      {overview.canManage ? (
        <EditLevelsDialog
          projectId={projectId}
          open={editingLevels}
          onOpenChange={setEditingLevels}
          onChanged={() => {
            cacheRef.current.clear();
            void loadOverview();
            void loadList();
            onChanged?.();
          }}
        />
      ) : null}
      <ScheduleDialog target={planning} onClose={() => setPlanning(null)} onSaved={() => void refresh()} />
      <PlacePicker
        open={picker}
        tab={tab}
        overview={overview}
        onClose={() => setPicker(false)}
        onPick={(id) => {
          if (tab === "outside") {
            const [kind, rest] = [id.slice(0, 2), id.slice(2)];
            if (kind === "o:") {
              const f = overview.outsideFloors.find((x) => x.id === rest);
              if (f) setBuildingId(f.buildingId);
              setOutsideFloorId(rest);
            } else {
              setBuildingId(rest);
              setOutsideFloorId(null);
            }
          } else setFloorId(id);
          setPicker(false);
        }}
      />
      {view?.facade ? (
        <MarkManyDialog
          open={markMany}
          facade={view.facade}
          onClose={() => setMarkMany(false)}
          onSave={async (input) => {
            const r = await setFacesBulk({ projectId, buildingId: view.facade!.buildingId, ...input });
            if (!r.ok) return r.error;
            setMarkMany(false);
            setToast({ kind: "ok", text: `${input.state === "done" ? "Marked" : "Cleared"} on ${r.data.floors} ${r.data.floors === 1 ? "floor" : "floors"}` });
            cacheRef.current.clear();
            void refresh();
            return null;
          }}
        />
      ) : null}
    </section>
  );
}

type Filter = "all" | "todo" | "doing" | "done" | "review";

const FILTERS: { key: Filter; label: string }[] = [
  { key: "all", label: "All" },
  { key: "todo", label: "To do" },
  { key: "doing", label: "In progress" },
  { key: "done", label: "Done" },
  { key: "review", label: "Needs review" },
];

function matchesFilter(step: ChecklistStep, f: Filter): boolean {
  if (f === "all") return true;
  if (f === "todo") return step.status === "pending" && !step.na;
  if (f === "doing") return step.status === "in_progress";
  if (f === "done") return step.status === "completed";
  return step.status === "completed" && step.verification !== "verified";
}

function scheduleStatusLabel(actual: number | null, planned: number | null): { text: string; tone: string } | null {
  if (planned == null || actual == null) return null;
  if (actual >= 100) return { text: "Complete", tone: "bg-emerald-100 text-emerald-900 dark:bg-emerald-900/40 dark:text-emerald-100" };
  if (actual >= planned) return { text: "On track", tone: "bg-lime-100 text-lime-900 dark:bg-lime-900/40 dark:text-lime-100" };
  const behind = planned > 0 ? ((planned - actual) / planned) * 100 : 0;
  return behind < 20
    ? { text: `Behind ${Math.round(planned - actual)} pts`, tone: "bg-amber-100 text-amber-900 dark:bg-amber-900/40 dark:text-amber-100" }
    : { text: `Behind ${Math.round(planned - actual)} pts`, tone: "bg-red-100 text-red-900 dark:bg-red-900/40 dark:text-red-100" };
}

const faceTone = (state: "done" | "na" | null) =>
  state === "done"
    ? "bg-[#4d7c0f] text-white"
    : state === "na"
      ? "bg-slate-100 text-slate-400 line-through dark:bg-slate-800 dark:text-slate-500"
      : "bg-white text-slate-500 ring-1 ring-inset ring-slate-200 dark:bg-slate-900 dark:text-slate-400 dark:ring-slate-700";

/** Whole building: every floor's outside, one layer at a time, face by face. Tap a floor to tick it. */
function FacadeOverview({
  facade,
  canEdit,
  onOpenFloor,
  onMarkMany,
}: {
  facade: ChecklistFacade;
  canEdit: boolean;
  onOpenFloor: (floorId: string) => void;
  onMarkMany: () => void;
}) {
  const [layer, setLayer] = useState<number>(facade.layers[0]?.number ?? 1);
  const current = facade.layers.find((l) => l.number === layer) ?? facade.layers[0];
  let done = 0;
  let total = 0;
  for (const f of facade.floors) {
    const cell = facade.cells[`${f.id}:${current?.number}`];
    if (!cell) continue;
    for (const face of FACES) {
      if (cell[face] === "na") continue;
      total += 1;
      if (cell[face] === "done") done += 1;
    }
  }
  return (
    <div className="rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 pt-3">
        <div>
          <p className="font-medium text-slate-900 dark:text-white">Façade by floor</p>
          <p className="text-xs text-slate-500">
            {current?.name ?? "Layer"}: {done} of {total} faces done. Tap a floor to tick its faces.
          </p>
        </div>
        {canEdit ? (
          <Button type="button" size="sm" className="h-10 bg-[#4d7c0f] text-white hover:bg-[#3f6a0c]" onClick={onMarkMany}>
            Mark many floors
          </Button>
        ) : null}
      </div>
      <div role="tablist" aria-label="Outside layer" className="mt-2 flex gap-1.5 overflow-x-auto px-4 pb-1">
        {facade.layers.map((l) => (
          <button
            key={l.number}
            type="button"
            role="tab"
            aria-selected={l.number === current?.number}
            onClick={() => setLayer(l.number)}
            className={cn(
              "min-h-9 shrink-0 rounded-full border px-3 text-sm font-medium",
              l.number === current?.number
                ? "border-slate-900 bg-slate-900 text-white dark:border-white dark:bg-white dark:text-slate-900"
                : "border-slate-200 text-slate-700 dark:border-slate-700 dark:text-slate-300"
            )}
          >
            {l.name}
          </button>
        ))}
      </div>
      <div className="max-h-[420px] overflow-auto px-3 pb-3">
        <table className="w-full min-w-[320px] border-separate border-spacing-1 text-xs">
          <thead className="sticky top-0 bg-white dark:bg-slate-900">
            <tr className="text-left text-slate-500">
              <th scope="col" className="px-1 font-semibold">Floor</th>
              {FACES.map((f) => (
                <th key={f} scope="col" className="px-1 text-center font-semibold">
                  {FACE_LABELS[f]}
                </th>
              ))}
              <th scope="col" className="px-1 text-right font-semibold">Floor %</th>
            </tr>
          </thead>
          <tbody>
            {facade.floors.map((fl) => {
              const cell = facade.cells[`${fl.id}:${current?.number}`];
              return (
                <tr key={fl.id} className="cursor-pointer" onClick={() => onOpenFloor(fl.id)}>
                  <th scope="row" className="max-w-[110px] truncate px-1 text-left font-medium text-slate-700 dark:text-slate-300">
                    <button type="button" className="min-h-9 truncate text-left underline-offset-2 hover:underline" onClick={() => onOpenFloor(fl.id)}>
                      {fl.name}
                    </button>
                  </th>
                  {FACES.map((f) => {
                    const state = cell ? cell[f] : null;
                    return (
                      <td key={f}>
                        <span
                          title={`${FACE_LABELS[f]}, ${fl.name}: ${state === "done" ? "done" : state === "na" ? "not on this floor" : "not done"}`}
                          className={cn("block h-8 rounded-md text-center leading-8 font-medium", faceTone(state))}
                        >
                          {state === "done" ? "✓" : state === "na" ? "N/A" : "—"}
                        </span>
                      </td>
                    );
                  })}
                  <td className="px-1 text-right tabular-nums text-slate-600 dark:text-slate-300">{Math.round(fl.percent)}%</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** One layer, chosen faces, a range of floors at once (a gondola drop). */
function MarkManyDialog({
  open,
  facade,
  onClose,
  onSave,
}: {
  open: boolean;
  facade: ChecklistFacade;
  onClose: () => void;
  onSave: (input: { layer: number; faces: Face[]; floorIds: string[]; state: "done" | "clear" }) => Promise<string | null>;
}) {
  // Floors listed bottom first here, so "from" reads lower → higher.
  const floors = useMemo(() => [...facade.floors].reverse(), [facade.floors]);
  const [layer, setLayer] = useState<number>(facade.layers[0]?.number ?? 1);
  const [faces, setFaces] = useState<Set<Face>>(new Set(FACES));
  const [from, setFrom] = useState<string>("");
  const [to, setTo] = useState<string>("");
  const [state, setState] = useState<"done" | "clear">("done");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setFrom((cur) => cur || floors[0]?.id || "");
    setTo((cur) => cur || floors[floors.length - 1]?.id || "");
  }, [open, floors]);

  const i = floors.findIndex((f) => f.id === from);
  const j = floors.findIndex((f) => f.id === to);
  const picked = i >= 0 && j >= 0 ? floors.slice(Math.min(i, j), Math.max(i, j) + 1) : [];
  const select = "h-11 w-full rounded-lg border border-input bg-background px-2 text-base";

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-md overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Mark many floors</DialogTitle>
          <DialogDescription>Tick the same faces on a run of floors. Faces marked N/A on a floor stay N/A.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <label className="block space-y-1 text-sm">
            <span className="font-medium text-slate-700 dark:text-slate-200">Work</span>
            <select value={layer} onChange={(e) => setLayer(Number(e.target.value))} className={select}>
              {facade.layers.map((l) => (
                <option key={l.number} value={l.number}>
                  {l.name}
                </option>
              ))}
            </select>
          </label>
          <fieldset className="space-y-1 text-sm">
            <legend className="font-medium text-slate-700 dark:text-slate-200">Faces</legend>
            <div className="grid grid-cols-4 gap-1.5">
              {FACES.map((f) => {
                const on = faces.has(f);
                return (
                  <button
                    key={f}
                    type="button"
                    aria-pressed={on}
                    onClick={() =>
                      setFaces((prev) => {
                        const n = new Set(prev);
                        if (n.has(f)) n.delete(f);
                        else n.add(f);
                        return n;
                      })
                    }
                    className={cn(
                      "min-h-11 rounded-lg border text-sm font-medium",
                      on ? "border-[#4d7c0f] bg-[#4d7c0f] text-white" : "border-slate-200 text-slate-700 dark:border-slate-700 dark:text-slate-300"
                    )}
                  >
                    {FACE_LABELS[f]}
                  </button>
                );
              })}
            </div>
          </fieldset>
          <div className="grid grid-cols-2 gap-2">
            <label className="block space-y-1 text-sm">
              <span className="font-medium text-slate-700 dark:text-slate-200">From floor</span>
              <select value={from} onChange={(e) => setFrom(e.target.value)} className={select}>
                {floors.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="block space-y-1 text-sm">
              <span className="font-medium text-slate-700 dark:text-slate-200">To floor</span>
              <select value={to} onChange={(e) => setTo(e.target.value)} className={select}>
                {floors.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div role="radiogroup" aria-label="Mark as" className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1 dark:bg-slate-800">
            {(
              [
                ["done", "Done"],
                ["clear", "Clear (undo)"],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                role="radio"
                aria-checked={state === key}
                onClick={() => setState(key)}
                className={cn(
                  "min-h-10 rounded-lg text-sm font-medium",
                  state === key ? "bg-white text-slate-900 shadow-sm dark:bg-slate-950 dark:text-white" : "text-slate-600 dark:text-slate-300"
                )}
              >
                {label}
              </button>
            ))}
          </div>
          {error ? (
            <p role="alert" className="text-sm text-red-700 dark:text-red-400">
              {error}
            </p>
          ) : null}
          <Button
            type="button"
            className="h-12 w-full bg-[#4d7c0f] text-base text-white hover:bg-[#3f6a0c]"
            disabled={saving || faces.size === 0 || picked.length === 0}
            onClick={async () => {
              setSaving(true);
              const err = await onSave({ layer, faces: FACES.filter((f) => faces.has(f)), floorIds: picked.map((f) => f.id), state });
              setSaving(false);
              setError(err);
            }}
          >
            {saving ? <Loader2 className="animate-spin" aria-hidden /> : null}
            {state === "done" ? "Mark" : "Clear"} {faces.size} {faces.size === 1 ? "face" : "faces"} on {picked.length} {picked.length === 1 ? "floor" : "floors"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

type PlanTarget = {
  name: string;
  start: string | null;
  end: string | null;
  save: (start: string | null, end: string | null) => Promise<{ ok: boolean; error?: string }>;
};

/** Under a phase header: its planned dates and whether it is on time. */
function PhasePlanLine({ phase, canEdit, onPlan }: { phase: ChecklistPhase; canEdit: boolean; onPlan: () => void }) {
  const hasDates = Boolean(phase.plannedStart || phase.plannedEnd);
  if (!hasDates && !canEdit) return null;
  const status = scheduleStatusLabel(phase.percent ?? 0, phase.plannedPercent);
  const range = hasDates
    ? `${phase.plannedStart ? formatDate(phase.plannedStart) : "…"} – ${phase.plannedEnd ? formatDate(phase.plannedEnd) : "…"}`
    : null;
  return (
    <div className="-mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 pb-2 pl-12 pr-4 text-xs text-slate-500">
      <CalendarDays className="h-3.5 w-3.5 shrink-0" aria-hidden />
      <span>{range ? `Plan ${range}` : "No planned dates"}</span>
      {status ? <span className={cn("rounded-full px-2 py-0.5 font-medium", status.tone)}>{status.text}</span> : null}
      {canEdit ? (
        <button type="button" onClick={onPlan} className="ml-auto min-h-8 rounded-md px-2 font-medium text-slate-700 underline-offset-2 hover:underline dark:text-slate-200">
          {hasDates ? "Change dates" : "Plan dates"}
        </button>
      ) : null}
    </div>
  );
}

function ScheduleDialog({ target, onClose, onSaved }: { target: PlanTarget | null; onClose: () => void; onSaved: () => void }) {
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    setStart(target?.start ?? "");
    setEnd(target?.end ?? "");
    setError(null);
  }, [target]);
  async function save(clear = false) {
    if (!target) return;
    setSaving(true);
    const r = await target.save(clear ? null : start || null, clear ? null : end || null);
    setSaving(false);
    if (!r.ok) setError(r.error ?? "Could not save the dates.");
    else {
      onClose();
      onSaved();
    }
  }
  return (
    <Dialog open={Boolean(target)} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>Plan dates</DialogTitle>
          <DialogDescription>
            {target?.name}: planned % for this phase rises evenly from start to finish. The floor&apos;s planned line and On track / Behind follow these dates.
          </DialogDescription>
        </DialogHeader>
        <label className="grid gap-1 text-sm">
          <span className="font-medium text-slate-700 dark:text-slate-300">Start</span>
          <input type="date" value={start} onChange={(e) => setStart(e.target.value)} className="h-11 rounded-lg border border-input bg-background px-3 text-base" />
        </label>
        <label className="grid gap-1 text-sm">
          <span className="font-medium text-slate-700 dark:text-slate-300">Finish</span>
          <input type="date" value={end} min={start || undefined} onChange={(e) => setEnd(e.target.value)} className="h-11 rounded-lg border border-input bg-background px-3 text-base" />
        </label>
        {error ? <p role="alert" className="text-sm text-red-600">{error}</p> : null}
        <div className="flex items-center justify-between gap-2">
          {target?.start || target?.end ? (
            <Button type="button" variant="ghost" className="text-slate-600" onClick={() => save(true)} disabled={saving}>
              Clear dates
            </Button>
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="button" onClick={() => save()} disabled={saving}>
              {saving ? <Loader2 className="animate-spin" aria-hidden /> : null} Save
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function StepRow({
  projectId,
  step,
  scans,
  canEdit,
  canVerify,
  busy,
  expanded,
  onToggle,
  onPrimary,
  onUndo,
  onNa,
  onPhotos,
  onFace,
  onChanged,
  onToast,
}: {
  projectId: string;
  step: ChecklistStep;
  scans: ChecklistScan[];
  canEdit: boolean;
  canVerify: boolean;
  busy: boolean;
  expanded: boolean;
  onToggle: () => void;
  onPrimary: () => void;
  onUndo: () => void;
  onNa: () => void;
  onPhotos: () => void;
  onFace: (face: Face, state: "done" | "na" | "clear") => void;
  onChanged: () => void;
  onToast: (t: { kind: "ok" | "error"; text: string }) => void;
}) {
  const photos = step.photos.start + step.photos.end;
  const meta =
    step.na
      ? "Not applicable here"
      : step.status === "completed"
        ? `Done ${step.workDate ? formatDate(step.workDate) : ago(step.endedAt)}${step.endedBy ? ` · ${step.endedBy}` : ""}`
        : step.status === "in_progress"
          ? `Started ${ago(step.startedAt)}${step.startedBy ? ` · ${step.startedBy}` : ""}`
          : step.photoExpected
            ? "Photo recommended"
            : "";
  return (
    <li className={cn(step.na && "opacity-60")}>
      <div className="flex items-center gap-3 px-4 py-3">
        {step.status === "completed" ? (
          <Check className="h-5 w-5 shrink-0 text-[#4d7c0f]" aria-label="Done" />
        ) : step.status === "in_progress" ? (
          <CircleDot className="h-5 w-5 shrink-0 text-amber-600" aria-label="In progress" />
        ) : (
          <Circle className="h-5 w-5 shrink-0 text-slate-300" aria-label="Not started" />
        )}
        <button type="button" onClick={onToggle} aria-expanded={expanded} className="min-w-0 flex-1 text-left">
          <span className={cn("block text-[15px] text-slate-900 dark:text-white", step.na && "line-through")}>{step.title}</span>
          {meta || photos || step.verification || step.note || step.evidence ? (
            <span className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-slate-500">
              {meta ? <span>{meta}</span> : null}
              {photos ? (
                <span className="inline-flex items-center gap-1">
                  <ImageIcon className="h-3.5 w-3.5" aria-hidden /> {photos}
                </span>
              ) : null}
              {step.evidence ? <span>360 linked</span> : null}
              {step.note ? <span>Note</span> : null}
              {step.verification === "verified" ? <span className="text-emerald-700 dark:text-emerald-400">Verified</span> : null}
              {step.verification === "rejected" ? <span className="text-red-700 dark:text-red-400">Rejected</span> : null}
            </span>
          ) : null}
        </button>
        {canEdit && !step.na && step.status !== "completed" ? (
          <Button
            type="button"
            size="sm"
            onClick={onPrimary}
            disabled={busy}
            className={cn("h-11 min-w-[88px] text-sm", step.status === "in_progress" ? "bg-[#4d7c0f] text-white hover:bg-[#3f6a0c]" : "bg-slate-900 text-white hover:bg-slate-800 dark:bg-white dark:text-slate-900")}
          >
            {busy ? <Loader2 className="animate-spin" aria-hidden /> : null}
            {step.status === "in_progress" ? "Done" : "Start"}
          </Button>
        ) : null}
        {canEdit ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button type="button" aria-label={`More for ${step.title}`} className="inline-flex h-11 w-9 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800">
                <MoreVertical className="h-5 w-5" aria-hidden />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={onToggle}>{expanded ? "Hide details" : "Details"}</DropdownMenuItem>
              <DropdownMenuItem onSelect={onPhotos}>Photos</DropdownMenuItem>
              {step.status !== "pending" ? <DropdownMenuItem onSelect={onUndo}>Undo last change</DropdownMenuItem> : null}
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={onNa}>{step.na ? "Mark as applicable" : "Not applicable here"}</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null}
      </div>
      {step.faces && !step.na ? (
        <div role="group" aria-label={`Faces for ${step.title}`} className="-mt-1 grid grid-cols-4 gap-1.5 px-4 pb-3 pl-12">
          {FACES.map((f) => {
            const state = step.faces?.[f] ?? null;
            return (
              <button
                key={f}
                type="button"
                disabled={!canEdit || state === "na"}
                aria-pressed={state === "done"}
                onClick={() => onFace(f, state === "done" ? "clear" : "done")}
                title={state === "na" ? `${FACE_LABELS[f]}: not on this floor` : undefined}
                className={cn("min-h-10 rounded-lg text-sm font-medium transition-colors disabled:cursor-default", faceTone(state))}
              >
                {state === "done" ? <Check className="mr-1 inline h-3.5 w-3.5" aria-hidden /> : null}
                {FACE_LABELS[f]}
              </button>
            );
          })}
        </div>
      ) : null}
      {expanded ? (
        <StepDetails projectId={projectId} step={step} scans={scans} canEdit={canEdit} canVerify={canVerify} onPhotos={onPhotos} onFace={onFace} onChanged={onChanged} onToast={onToast} />
      ) : null}
    </li>
  );
}

function StepDetails({
  projectId,
  step,
  scans,
  canEdit,
  canVerify,
  onPhotos,
  onFace,
  onChanged,
  onToast,
}: {
  projectId: string;
  step: ChecklistStep;
  scans: ChecklistScan[];
  canEdit: boolean;
  canVerify: boolean;
  onPhotos: () => void;
  onFace: (face: Face, state: "done" | "na" | "clear") => void;
  onChanged: () => void;
  onToast: (t: { kind: "ok" | "error"; text: string }) => void;
}) {
  const [note, setNote] = useState(step.note ?? "");
  const [workDate, setWorkDate] = useState(step.workDate ?? "");
  const [reviewNote, setReviewNote] = useState("");
  const [thumbs, setThumbs] = useState<StepPhoto[] | null>(null);
  const [saving, setSaving] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    if (step.photos.start + step.photos.end === 0) {
      setThumbs([]);
      return;
    }
    getStepPhotos({ projectId, stepId: step.id }).then((r) => {
      if (!cancelled) setThumbs(r.ok ? r.data : []);
    });
    return () => {
      cancelled = true;
    };
  }, [projectId, step.id, step.photos.start, step.photos.end]);

  async function run(key: string, fn: () => Promise<{ ok: boolean; error?: string }>, okText: string) {
    setSaving(key);
    const r = await fn();
    setSaving(null);
    if (!r.ok) onToast({ kind: "error", text: r.error ?? "Could not save." });
    else {
      onToast({ kind: "ok", text: okText });
      onChanged();
    }
  }

  const row = "grid gap-1 text-sm sm:grid-cols-[8.5rem_1fr] sm:items-center";
  const lbl = "text-xs font-medium uppercase tracking-wide text-slate-500";
  return (
    <div className="space-y-3 bg-slate-50 px-4 pb-4 pt-3 text-sm dark:bg-slate-950/50">
      {step.faces && canEdit ? (
        <div className={row}>
          <span className={lbl}>No wall here</span>
          <span className="flex flex-wrap gap-1.5">
            {FACES.map((f) => {
              const na = step.faces?.[f] === "na";
              return (
                <button
                  key={f}
                  type="button"
                  aria-pressed={na}
                  onClick={() => onFace(f, na ? "clear" : "na")}
                  className={cn(
                    "min-h-9 rounded-md border px-2.5 text-xs font-medium",
                    na ? "border-slate-500 bg-slate-200 text-slate-800 dark:bg-slate-700 dark:text-slate-100" : "border-slate-200 text-slate-600 dark:border-slate-700 dark:text-slate-300"
                  )}
                >
                  {FACE_LABELS[f]} {na ? "· N/A" : ""}
                </button>
              );
            })}
          </span>
        </div>
      ) : null}
      <div className={row}>
        <span className={lbl}>Started</span>
        <span className="text-slate-800 dark:text-slate-200">{step.startedAt ? `${formatDate(step.startedAt)}${step.startedBy ? ` · ${step.startedBy}` : ""}` : "—"}</span>
      </div>
      <div className={row}>
        <span className={lbl}>Done</span>
        <span className="text-slate-800 dark:text-slate-200">{step.endedAt ? `${formatDate(step.endedAt)}${step.endedBy ? ` · ${step.endedBy}` : ""}` : "—"}</span>
      </div>
      {step.status !== "pending" ? (
        <div className={row}>
          <span className={lbl}>Work date</span>
          {canEdit ? (
            <span className="flex flex-wrap items-center gap-2">
              <input type="date" value={workDate} max={new Date().toISOString().slice(0, 10)} onChange={(e) => setWorkDate(e.target.value)} className="h-10 rounded-lg border border-input bg-background px-2 text-base" aria-label="Work date" />
              {workDate !== (step.workDate ?? "") ? (
                <Button type="button" size="sm" variant="outline" disabled={saving === "date"} onClick={() => run("date", () => updateChecklistStep({ projectId, stepId: step.id, workDate: workDate || null }), "Date saved")}>
                  Save date
                </Button>
              ) : null}
            </span>
          ) : (
            <span>{step.workDate ? formatDate(step.workDate) : "—"}</span>
          )}
        </div>
      ) : null}
      <div className={row}>
        <span className={lbl}>Photos</span>
        <span className="flex flex-wrap items-center gap-2">
          {thumbs === null ? (
            <Loader2 className="h-4 w-4 animate-spin text-slate-400" aria-hidden />
          ) : (
            thumbs.slice(0, 4).map((p) => (
              <a key={p.id} href={p.url} target="_blank" rel="noreferrer" className="block overflow-hidden rounded-md border border-slate-200 dark:border-slate-800">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={p.url} alt={p.kind === "start" ? "At start" : "When done"} className="h-14 w-14 object-cover" loading="lazy" />
              </a>
            ))
          )}
          <Button type="button" size="sm" variant="outline" onClick={onPhotos}>
            <Camera aria-hidden /> {thumbs && thumbs.length > 0 ? "All photos" : "Add photo"}
          </Button>
        </span>
      </div>
      <div className={row}>
        <span className={lbl}>360 evidence</span>
        {canEdit ? (
          <span className="flex flex-wrap items-center gap-2">
            <select
              aria-label="360 scan as evidence"
              value={step.evidence?.id ?? ""}
              onChange={(e) => run("evidence", () => setChecklistEvidence({ projectId, stepId: step.id, tourId: e.target.value || null }), e.target.value ? "Scan linked" : "Scan removed")}
              className="h-10 max-w-full rounded-lg border border-input bg-background px-2 text-sm"
            >
              <option value="">{scans.length ? "No scan linked" : "No scans for this place yet"}</option>
              {scans.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                  {s.date ? ` · ${formatDate(s.date)}` : ""}
                </option>
              ))}
            </select>
            {step.evidence ? (
              <a href={step.evidence.url} target="_blank" rel="noreferrer" className="text-sm font-medium underline underline-offset-2">
                Open scan
              </a>
            ) : null}
          </span>
        ) : step.evidence ? (
          <a href={step.evidence.url} target="_blank" rel="noreferrer" className="underline underline-offset-2">
            {step.evidence.name}
          </a>
        ) : (
          <span>—</span>
        )}
      </div>
      <div className={row}>
        <span className={lbl}>Note</span>
        {canEdit ? (
          <span className="grid gap-2">
            <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} maxLength={1000} placeholder="e.g. Flat 302 kitchen pending" className="w-full rounded-lg border border-input bg-background px-3 py-2 text-base" aria-label="Note" />
            {note !== (step.note ?? "") ? (
              <Button type="button" size="sm" variant="outline" className="justify-self-start" disabled={saving === "note"} onClick={() => run("note", () => updateChecklistStep({ projectId, stepId: step.id, note: note || null }), "Note saved")}>
                Save note
              </Button>
            ) : null}
          </span>
        ) : (
          <span>{step.note || "—"}</span>
        )}
      </div>
      <div className={row}>
        <span className={lbl}>Review</span>
        <span className="grid gap-2">
          <span className="text-slate-800 dark:text-slate-200">
            {step.verification === "verified"
              ? `Verified${step.verifiedBy ? ` by ${step.verifiedBy}` : ""}`
              : step.verification === "rejected"
                ? `Rejected${step.verifiedBy ? ` by ${step.verifiedBy}` : ""}${step.verificationNote ? `: ${step.verificationNote}` : ""}`
                : step.status === "completed"
                  ? "Waiting for review"
                  : "Reviewed once done"}
          </span>
          {canVerify && step.status === "completed" ? (
            <span className="grid gap-2 sm:flex sm:items-center">
              <input value={reviewNote} onChange={(e) => setReviewNote(e.target.value)} maxLength={500} placeholder="Note (needed to reject)" className="h-10 min-w-0 flex-1 rounded-lg border border-input bg-background px-3 text-base" aria-label="Review note" />
              <span className="flex gap-2">
                <Button type="button" size="sm" className="h-10 bg-[#4d7c0f] text-white hover:bg-[#3f6a0c]" disabled={saving === "verify"} onClick={() => run("verify", () => verifyChecklistStep({ projectId, stepId: step.id, decision: "verified", note: reviewNote || null }), "Verified")}>
                  Verify
                </Button>
                <Button type="button" size="sm" variant="outline" className="h-10" disabled={saving === "verify" || !reviewNote.trim()} onClick={() => run("verify", () => verifyChecklistStep({ projectId, stepId: step.id, decision: "rejected", note: reviewNote }), "Rejected; the team was told")}>
                  Reject
                </Button>
              </span>
            </span>
          ) : null}
        </span>
      </div>
    </div>
  );
}

/** Start / Done: take a photo, choose one, or skip. */
function PhotoSheet({ pending, onClose, onConfirm }: { pending: PendingAction | null; onClose: () => void; onConfirm: (photo: File | null) => void }) {
  const cameraRef = useRef<HTMLInputElement>(null);
  const galleryRef = useRef<HTMLInputElement>(null);
  const pick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] ?? null;
    e.target.value = "";
    if (file) onConfirm(file);
  };
  return (
    <Dialog open={Boolean(pending)} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>{pending?.action === "done" ? "Mark done" : "Start"}: add a photo?</DialogTitle>
          <DialogDescription>
            {pending?.step.title}
            {pending?.step.photoExpected ? " · a photo is recommended for this step." : ""}
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-2">
          <Button type="button" className="h-14 bg-[#4d7c0f] text-base text-white hover:bg-[#3f6a0c]" onClick={() => cameraRef.current?.click()}>
            <Camera aria-hidden /> Take photo
          </Button>
          <Button type="button" variant="outline" className="h-12 text-base" onClick={() => galleryRef.current?.click()}>
            <ImageIcon aria-hidden /> Choose from gallery
          </Button>
          <Button type="button" variant="ghost" className="h-12 text-base" onClick={() => onConfirm(null)}>
            {pending?.action === "done" ? "Mark done without photo" : "Start without photo"}
          </Button>
        </div>
        <input ref={cameraRef} type="file" accept="image/*" capture="environment" className="sr-only" tabIndex={-1} aria-hidden onChange={pick} />
        <input ref={galleryRef} type="file" accept="image/*" className="sr-only" tabIndex={-1} aria-hidden onChange={pick} />
      </DialogContent>
    </Dialog>
  );
}

function PhotosDialog({
  projectId,
  step,
  onClose,
  onAdded,
  canEdit,
}: {
  projectId: string;
  step: ChecklistStep | null;
  onClose: () => void;
  onAdded: () => void;
  canEdit: boolean;
}) {
  const [photos, setPhotos] = useState<StepPhoto[] | null>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!step) return;
    let cancelled = false;
    setPhotos(null);
    setError(null);
    getStepPhotos({ projectId, stepId: step.id }).then((r) => {
      if (!cancelled) {
        if (r.ok) setPhotos(r.data);
        else setError(r.error);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [projectId, step]);

  async function add(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !step) return;
    setUploading(true);
    setError(null);
    try {
      await uploadStepPhoto(projectId, step.id, step.status === "completed" ? "end" : step.status === "in_progress" ? "start" : "other", file);
      const r = await getStepPhotos({ projectId, stepId: step.id });
      if (r.ok) setPhotos(r.data);
      onAdded();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Upload failed.");
    } finally {
      setUploading(false);
    }
  }

  const label = (k: StepPhoto["kind"]) => (k === "start" ? "At start" : k === "end" ? "When done" : "Photo");
  return (
    <Dialog open={Boolean(step)} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Photos</DialogTitle>
          <DialogDescription>{step?.title}</DialogDescription>
        </DialogHeader>
        {!photos ? (
          error ? (
            <p className="text-sm text-red-600">{error}</p>
          ) : (
            <div className="flex h-24 items-center justify-center text-sm text-slate-500">
              <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> Loading…
            </div>
          )
        ) : photos.length === 0 ? (
          <p className="text-sm text-slate-500">No photos yet.</p>
        ) : (
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {photos.map((p) => (
              <li key={p.id}>
                <a href={p.url} target="_blank" rel="noreferrer" className="block overflow-hidden rounded-lg border border-slate-200 dark:border-slate-800">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={p.url} alt={`${label(p.kind)}: ${step?.title ?? ""}`} className="aspect-square w-full object-cover" loading="lazy" />
                </a>
                <p className="mt-1 text-xs text-slate-500">
                  {label(p.kind)} · {formatDate(p.createdAt)}
                  {p.by ? ` · ${p.by}` : ""}
                </p>
              </li>
            ))}
          </ul>
        )}
        {error && photos ? <p className="text-sm text-red-600">{error}</p> : null}
        {canEdit ? (
          <>
            <Button type="button" variant="outline" className="h-12" disabled={uploading} onClick={() => inputRef.current?.click()}>
              {uploading ? <Loader2 className="animate-spin" aria-hidden /> : <Camera aria-hidden />} Add photo
            </Button>
            <input ref={inputRef} type="file" accept="image/*" capture="environment" className="sr-only" tabIndex={-1} aria-hidden onChange={add} />
          </>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function PlacePicker({
  open,
  tab,
  overview,
  onClose,
  onPick,
}: {
  open: boolean;
  tab: Tab;
  overview: ChecklistOverview;
  onClose: () => void;
  onPick: (id: string) => void;
}) {
  const [q, setQ] = useState("");
  const items =
    tab === "outside"
      ? overview.buildings.flatMap((b) => [
          { id: `b:${b.id}`, label: `${b.name} · Whole building`, group: b.name, percent: b.percent, type: null as string | null },
          ...overview.outsideFloors
            .filter((f) => f.buildingId === b.id)
            .map((f) => ({ id: `o:${f.id}`, label: `${b.name} · ${f.name}`, group: b.name, percent: f.percent, type: null as string | null })),
        ])
      : overview.floors.map((f) => ({ id: f.id, label: f.label, group: f.buildingName, percent: f.percent, type: f.levelType === "typical" ? null : LEVEL_TYPE_LABELS[f.levelType] }));
  const shown = items.filter((i) => i.label.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[85vh] max-w-md overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{tab === "outside" ? "Choose where (outside)" : "Choose a floor"}</DialogTitle>
        </DialogHeader>
        <label className="relative block">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search"
            aria-label="Search"
            className="h-11 w-full rounded-lg border border-input bg-background pl-9 pr-3 text-base"
          />
        </label>
        <ul className="divide-y divide-slate-100 dark:divide-slate-800">
          {shown.map((i) => (
            <li key={i.id}>
              <button type="button" onClick={() => onPick(i.id)} className="flex min-h-12 w-full items-center gap-3 py-2 text-left">
                <span className="min-w-0 flex-1 truncate text-[15px] text-slate-900 dark:text-white">
                  {i.label}
                  {i.type ? <span className="ml-2 rounded bg-slate-100 px-1.5 py-0.5 text-xs font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">{i.type}</span> : null}
                </span>
                <span className="h-1.5 w-16 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                  <span className="block h-full rounded-full bg-[#4d7c0f]" style={{ width: `${Math.min(100, i.percent)}%` }} />
                </span>
                <span className="w-10 text-right text-sm tabular-nums text-slate-600 dark:text-slate-300">{Math.round(i.percent)}%</span>
              </button>
            </li>
          ))}
        </ul>
      </DialogContent>
    </Dialog>
  );
}
