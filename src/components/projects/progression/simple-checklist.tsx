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
import { ChecklistPartner } from "@/components/sponsors/client-partner";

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
  /** Outside: floor-by-floor chart, or the whole-building list. */
  const [outsideView, setOutsideView] = useState<"floors" | "building">("floors");
  const [sidesFor, setSidesFor] = useState<{ floorId: string; layer: number } | null>(null);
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
    }, 300);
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

  // Edit steps: on the whole-building outside view, the per-floor list too (first when the chart shows).
  const editLists = useMemo(() => {
    const own = view?.lists ?? [];
    const perFloor = tab === "outside" && !outsideFloorId ? (view?.facade?.templates ?? []) : [];
    return outsideView === "floors" ? [...perFloor, ...own] : [...own, ...perFloor];
  }, [view, tab, outsideFloorId, outsideView]);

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
        ? `${building?.name ?? "Pick a building"} · ${outsideFloor ? `${outsideFloor.name} · ` : ""}Outside`
        : "Site works";
  const allSteps = view?.phases.flatMap((p) => p.steps) ?? [];
  const next = allSteps.find((s) => s.id === view?.nextStepId) ?? null;
  // Open stage on this floor, for the Tier 2 partner line under the list.
  const openPhase = next ? view?.phases.find((p) => p.steps.some((s) => s.id === next.id)) ?? null : null;
  const stageText = openPhase && next ? `${openPhase.name} ${next.title}` : "";
  const canEdit = overview.canEdit;
  // The big % is the place's whole %, from the same numbers as the tabs and the picker.
  const headerPercent =
    tab === "inside"
      ? (floor?.percent ?? view?.percent ?? 0)
      : tab === "outside"
        ? (outsideFloor?.percent ?? building?.percent ?? view?.percent ?? 0)
        : overview.parts.site;
  /** Outside, whole building, "Floor by floor": the chart replaces the list. */
  const floorChart = tab === "outside" && !outsideFloorId && outsideView === "floors" && Boolean(view?.facade && view.facade.floors.length > 0);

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
          <span className="shrink-0 text-right">
            <span className="block font-display text-2xl font-bold leading-none tabular-nums text-slate-900 dark:text-white">{pct(headerPercent)}</span>
            <span className="mt-1 block text-xs text-slate-500">{tab === "inside" ? "this floor" : tab === "outside" ? (outsideFloor ? "this floor" : "this building") : "site works"}</span>
          </span>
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
            Tabs show the whole project. Project {pct(overview.percent)} = Inside {overview.split.inside}% · Outside {overview.split.outside}% · Site {overview.split.site}%
          </p>
          {overview.canManage ? (
            <div className="flex items-center gap-1">
              <button type="button" onClick={() => setEditingLevels(true)} className="min-h-9 rounded-md px-2 text-sm font-medium text-slate-700 underline-offset-2 hover:underline dark:text-slate-200">
                Edit levels
              </button>
              {editLists.length > 0 ? (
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
          <ChevronRight className="h-4 w-4 rotate-180" aria-hidden /> Back to all floors
        </button>
      ) : null}

      {tab === "outside" && !outsideFloorId && view?.facade && view.facade.floors.length > 0 ? (
        <div role="tablist" aria-label="Outside work" className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1 dark:bg-slate-800">
          {(
            [
              ["floors", "Floor by floor"],
              ["building", "Whole building"],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={outsideView === key}
              onClick={() => setOutsideView(key)}
              className={cn(
                "min-h-11 rounded-lg px-2 text-sm font-medium transition-colors",
                outsideView === key ? "bg-white text-slate-900 shadow-sm dark:bg-slate-950 dark:text-white" : "text-slate-600 dark:text-slate-300"
              )}
            >
              {label}
            </button>
          ))}
        </div>
      ) : null}

      {floorChart && view?.facade ? (
        <FloorWorkChart facade={view.facade} canEdit={canEdit || overview.canVerify} onOpen={(floorId, layer) => setSidesFor({ floorId, layer })} />
      ) : null}

      {/* Next up */}
      {next && canEdit && !floorChart ? (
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
      {view && view.phases.length > 0 && !floorChart ? (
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
      {floorChart ? null : loading && !view ? (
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

      {!floorChart && stageText ? <ChecklistPartner projectId={projectId} stageText={stageText} /> : null}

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
          lists={editLists}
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
        <SidesDialog
          target={sidesFor}
          facade={view.facade}
          projectId={projectId}
          canEdit={canEdit}
          canVerify={overview.canVerify}
          onClose={() => setSidesFor(null)}
          onChanged={() => {
            cacheRef.current.clear();
            void refresh();
          }}
          onNa={async (stepId, face, na) => {
            const r = await setStepFace({ projectId, stepId, face, state: na ? "na" : "clear" });
            if (!r.ok) return r.error;
            cacheRef.current.clear();
            void refresh();
            return null;
          }}
          onSave={async ({ layer, floorIds, done, notDone }) => {
            const facade = view.facade!;
            const buildingId = facade.buildingId;
            const cells = floorIds.map((id) => facade.cells[`${id}:${layer}`]);
            // Only send what changes: sides to tick that aren't done yet, sides to untick that are.
            done = done.filter((f) => cells.some((c) => c && c[f] !== "done" && c[f] !== "na"));
            notDone = notDone.filter((f) => cells.some((c) => c?.[f] === "done"));
            if (done.length) {
              const r = await setFacesBulk({ projectId, buildingId, layer, faces: done, floorIds, state: "done" });
              if (!r.ok) return r.error;
            }
            if (notDone.length) {
              const r = await setFacesBulk({ projectId, buildingId, layer, faces: notDone, floorIds, state: "clear" });
              if (!r.ok) return r.error;
            }
            setSidesFor(null);
            setToast({ kind: "ok", text: `Saved for ${floorIds.length} ${floorIds.length === 1 ? "floor" : "floors"}` });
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

/** Short column names for the per-floor outside work. */
const WORK_SHORT: Record<string, string> = {
  "External plaster": "Plaster",
  "RCC surface finish": "Surface",
  Waterproofing: "Water­proof",
  "Putty / primer": "Putty",
  Painting: "Paint",
  "Façade": "Façade",
  GP2: "GP2",
};

/**
 * Outside, floor by floor: the progress chart a site keeps on paper.
 * Floors down, work across; each box shows how many sides are done.
 */
function FloorWorkChart({ facade, canEdit, onOpen }: { facade: ChecklistFacade; canEdit: boolean; onOpen: (floorId: string, layer: number) => void }) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
      <p className="px-1 pb-2 text-sm text-slate-600 dark:text-slate-300">{canEdit ? "Tap a box to tick the sides that are finished." : "Sides finished on each floor."}</p>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[330px] border-separate border-spacing-1 text-sm">
          <thead>
            <tr className="text-xs text-slate-500">
              <th scope="col" className="px-1 text-left font-semibold">Floor</th>
              {facade.layers.map((l) => (
                <th key={l.number} scope="col" className="px-0.5 text-center font-semibold leading-tight">
                  {WORK_SHORT[l.name] ?? l.name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {facade.floors.map((fl) => (
              <tr key={fl.id}>
                <th scope="row" className="max-w-[96px] px-1 text-left align-middle">
                  <span className="block truncate font-medium text-slate-800 dark:text-slate-100">{fl.name}</span>
                  <span className="block text-xs font-normal tabular-nums text-slate-500">{Math.round(fl.percent)}%</span>
                </th>
                {facade.layers.map((l) => {
                  const cell = facade.cells[`${fl.id}:${l.number}`];
                  const open = cell ? FACES.filter((f) => cell[f] !== "na") : [];
                  const done = cell ? FACES.filter((f) => cell[f] === "done").length : 0;
                  const state = !cell ? "none" : open.length === 0 ? "na" : done >= open.length ? "done" : done > 0 ? "part" : "todo";
                  const label = `${fl.name}, ${l.name}: ${state === "na" ? "not needed" : `${done} of ${open.length} sides done`}`;
                  const box = cn(
                    "flex h-12 w-full min-w-[52px] items-center justify-center rounded-lg text-sm font-semibold tabular-nums",
                    state === "done" && "bg-[#4d7c0f] text-white",
                    state === "part" && "bg-amber-100 text-amber-900 ring-1 ring-inset ring-amber-300 dark:bg-amber-900/40 dark:text-amber-100 dark:ring-amber-700",
                    state === "todo" && "bg-white text-slate-400 ring-1 ring-inset ring-slate-200 dark:bg-slate-900 dark:text-slate-500 dark:ring-slate-700",
                    (state === "na" || state === "none") && "bg-slate-100 text-xs text-slate-400 dark:bg-slate-800 dark:text-slate-500"
                  );
                  const text = state === "done" ? <Check className="h-5 w-5" aria-hidden /> : state === "part" ? `${done}/${open.length}` : state === "na" ? "N/A" : "";
                  return (
                    <td key={l.number}>
                      {canEdit && cell ? (
                        <button type="button" aria-label={label} title={label} onClick={() => onOpen(fl.id, l.number)} className={cn(box, "transition-transform active:scale-95")}>
                          {text}
                        </button>
                      ) : (
                        <span aria-label={label} title={label} className={box}>
                          {text}
                        </span>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="flex flex-wrap items-center gap-x-3 gap-y-1 px-1 pt-2 text-xs text-slate-500">
        <span className="inline-flex items-center gap-1">
          <span className="inline-block h-3 w-3 rounded bg-[#4d7c0f]" aria-hidden /> All sides done
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="inline-block h-3 w-3 rounded bg-amber-200 dark:bg-amber-700" aria-hidden /> Some sides done
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="inline-block h-3 w-3 rounded ring-1 ring-inset ring-slate-300" aria-hidden /> Not started
        </span>
      </p>
    </div>
  );
}

/** One floor, one work: tick the sides done; optionally the same on other floors. */
function SidesDialog({
  target,
  facade,
  projectId,
  canEdit,
  canVerify,
  onClose,
  onChanged,
  onNa,
  onSave,
}: {
  target: { floorId: string; layer: number } | null;
  facade: ChecklistFacade;
  projectId: string;
  canEdit: boolean;
  canVerify: boolean;
  onClose: () => void;
  onChanged: () => void;
  onNa: (stepId: string, face: Face, na: boolean) => Promise<string | null>;
  onSave: (input: { layer: number; floorIds: string[]; done: Face[]; notDone: Face[] }) => Promise<string | null>;
}) {
  const key = target ? `${target.floorId}:${target.layer}` : "";
  const cell = target ? facade.cells[key] : undefined;
  const stepId = target ? facade.steps[key] : undefined;
  const floorName = facade.floors.find((f) => f.id === target?.floorId)?.name ?? "Floor";
  const workName = facade.layers.find((l) => l.number === target?.layer)?.name ?? "Work";
  const [ticked, setTicked] = useState<Set<Face>>(new Set());
  const [na, setNa] = useState<Set<Face>>(new Set());
  const [floors, setFloors] = useState<Set<string>>(new Set());
  const [showFloors, setShowFloors] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const info = target ? facade.info[key] : undefined;
  const [check, setCheck] = useState<"verified" | "rejected" | null>(null);
  const [photos, setPhotos] = useState<StepPhoto[] | null>(null);
  const [uploading, setUploading] = useState(false);
  const [checking, setChecking] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!stepId) return;
    let cancelled = false;
    setPhotos(null);
    getStepPhotos({ projectId, stepId }).then((r) => {
      if (!cancelled) setPhotos(r.ok ? r.data : []);
    });
    return () => {
      cancelled = true;
    };
  }, [projectId, stepId]);

  useEffect(() => {
    if (!target) return;
    setCheck(info?.verification ?? null);
    setTicked(new Set(FACES.filter((f) => cell?.[f] === "done")));
    setNa(new Set(FACES.filter((f) => cell?.[f] === "na")));
    setFloors(new Set([target.floorId]));
    setShowFloors(false);
    setError(null);
    // Only when a new box is opened.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const open = FACES.filter((f) => !na.has(f));
  const allTicked = open.length > 0 && open.every((f) => ticked.has(f));
  const others = facade.floors.filter((f) => f.id !== target?.floorId);
  const toggle = <T,>(set: Set<T>, v: T) => {
    const n = new Set(set);
    if (n.has(v)) n.delete(v);
    else n.add(v);
    return n;
  };

  return (
    <Dialog open={Boolean(target)} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-md overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {floorName} · {workName}
          </DialogTitle>
          <DialogDescription>Tick the sides that are finished.</DialogDescription>
        </DialogHeader>

        <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
          {FACES.map((f) => {
            const isNa = na.has(f);
            const on = ticked.has(f) && !isNa;
            return (
              <li key={f} className="flex items-center gap-2 pr-2">
                <label className={cn("flex min-h-14 flex-1 cursor-pointer items-center gap-3 px-3", isNa && "cursor-default opacity-50")}>
                  <input
                    type="checkbox"
                    checked={on}
                    disabled={isNa || !canEdit}
                    onChange={() => setTicked((t) => toggle(t, f))}
                    className="h-6 w-6 shrink-0 accent-[#4d7c0f]"
                  />
                  <span className={cn("text-base text-slate-900 dark:text-white", isNa && "line-through")}>{FACE_LABELS[f]} side</span>
                </label>
                {stepId && canEdit ? (
                  <button
                    type="button"
                    aria-pressed={isNa}
                    onClick={async () => {
                      const next = !isNa;
                      setNa((s) => toggle(s, f));
                      const err = await onNa(stepId, f, next);
                      if (err) {
                        setNa((s) => toggle(s, f));
                        setError(err);
                      }
                    }}
                    className="min-h-9 shrink-0 rounded-md px-2 text-xs font-medium text-slate-500 underline-offset-2 hover:underline"
                  >
                    {isNa ? "Has a wall" : "No wall here"}
                  </button>
                ) : null}
              </li>
            );
          })}
        </ul>

        {canEdit ? (
          <button
            type="button"
            onClick={() => setTicked(allTicked ? new Set() : new Set(open))}
            className="min-h-10 self-start rounded-md px-1 text-sm font-medium text-[#3f6a0c] underline-offset-2 hover:underline dark:text-lime-300"
          >
            {allTicked ? "Untick all" : "Tick all sides"}
          </button>
        ) : null}

        {stepId ? (
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium text-slate-800 dark:text-slate-100">Photos</span>
              {canEdit ? (
                <Button type="button" size="sm" variant="outline" className="h-10" disabled={uploading} onClick={() => fileRef.current?.click()}>
                  {uploading ? <Loader2 className="animate-spin" aria-hidden /> : <Camera aria-hidden />}
                  Add photo
                </Button>
              ) : null}
            </div>
            {photos === null ? (
              <Loader2 className="h-4 w-4 animate-spin text-slate-400" aria-hidden />
            ) : photos.length === 0 ? (
              <p className="text-sm text-slate-500">No photos yet.</p>
            ) : (
              <div className="flex gap-2 overflow-x-auto pb-1">
                {photos.map((ph) => (
                  <a key={ph.id} href={ph.url} target="_blank" rel="noreferrer" className="block shrink-0 overflow-hidden rounded-lg border border-slate-200 dark:border-slate-800">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={ph.url} alt={`${floorName} ${workName} photo`} className="h-16 w-16 object-cover" loading="lazy" />
                  </a>
                ))}
              </div>
            )}
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              capture="environment"
              className="sr-only"
              tabIndex={-1}
              aria-hidden
              onChange={async (e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (!file || !stepId) return;
                setUploading(true);
                setError(null);
                try {
                  await uploadStepPhoto(projectId, stepId, "end", file);
                  const r = await getStepPhotos({ projectId, stepId });
                  setPhotos(r.ok ? r.data : []);
                  onChanged();
                } catch (err) {
                  setError(err instanceof Error ? err.message : "Photo upload failed.");
                } finally {
                  setUploading(false);
                }
              }}
            />
          </div>
        ) : null}

        {stepId && info?.done ? (
          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 p-3 dark:border-slate-800">
            <span className="flex-1 text-sm">
              <span className="block font-medium text-slate-800 dark:text-slate-100">Checked by engineer</span>
              <span
                className={cn(
                  "text-sm",
                  check === "verified" ? "text-emerald-700 dark:text-emerald-400" : check === "rejected" ? "text-red-700 dark:text-red-400" : "text-amber-700 dark:text-amber-400"
                )}
              >
                {check === "verified" ? "Verified" : check === "rejected" ? "Rejected — needs rework" : "Waiting for check"}
              </span>
            </span>
            {canVerify
              ? (["verified", "rejected"] as const).map((decision) => (
                  <Button
                    key={decision}
                    type="button"
                    size="sm"
                    variant={decision === "verified" ? "default" : "outline"}
                    disabled={checking || check === decision}
                    className={cn("h-10", decision === "verified" && "bg-[#4d7c0f] text-white hover:bg-[#3f6a0c]")}
                    onClick={async () => {
                      setChecking(true);
                      setError(null);
                      const r = await verifyChecklistStep({ projectId, stepId, decision });
                      setChecking(false);
                      if (!r.ok) setError(r.error);
                      else {
                        setCheck(decision);
                        onChanged();
                      }
                    }}
                  >
                    {decision === "verified" ? "Verify" : "Reject"}
                  </Button>
                ))
              : null}
          </div>
        ) : null}

        {others.length > 0 && canEdit ? (
          <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-950/50">
            <button type="button" aria-expanded={showFloors} onClick={() => setShowFloors((v) => !v)} className="flex min-h-10 w-full items-center justify-between text-left text-sm font-medium text-slate-800 dark:text-slate-100">
              <span>
                Same on other floors?
                {floors.size > 1 ? <span className="ml-1 text-slate-500">({floors.size - 1} added)</span> : null}
              </span>
              {showFloors ? <ChevronDown className="h-4 w-4 text-slate-400" aria-hidden /> : <ChevronRight className="h-4 w-4 text-slate-400" aria-hidden />}
            </button>
            {showFloors ? (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {others.map((f) => {
                  const on = floors.has(f.id);
                  return (
                    <button
                      key={f.id}
                      type="button"
                      aria-pressed={on}
                      onClick={() => setFloors((s) => toggle(s, f.id))}
                      className={cn(
                        "min-h-10 rounded-lg border px-3 text-sm font-medium",
                        on ? "border-[#4d7c0f] bg-[#4d7c0f] text-white" : "border-slate-200 bg-white text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                      )}
                    >
                      {f.name}
                    </button>
                  );
                })}
              </div>
            ) : null}
          </div>
        ) : null}

        {error ? (
          <p role="alert" className="text-sm text-red-700 dark:text-red-400">
            {error}
          </p>
        ) : null}

        {canEdit ? (
        <Button
          type="button"
          className="h-12 w-full bg-[#4d7c0f] text-base text-white hover:bg-[#3f6a0c]"
          disabled={saving || !target}
          onClick={async () => {
            if (!target) return;
            setSaving(true);
            const err = await onSave({
              layer: target.layer,
              floorIds: [...floors],
              done: open.filter((f) => ticked.has(f)),
              notDone: open.filter((f) => !ticked.has(f)),
            });
            setSaving(false);
            setError(err);
          }}
        >
          {saving ? <Loader2 className="animate-spin" aria-hidden /> : null}
          Save{floors.size > 1 ? ` for ${floors.size} floors` : ""}
        </Button>
        ) : null}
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
        {canEdit && !step.na && step.status !== "completed" && !step.faces ? (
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
      ? overview.buildings.map((b) => ({ id: `b:${b.id}`, label: b.name, group: "Buildings", percent: b.percent, type: null as string | null }))
      : overview.floors.map((f) => ({ id: f.id, label: f.label, group: f.buildingName, percent: f.percent, type: f.levelType === "typical" ? null : LEVEL_TYPE_LABELS[f.levelType] }));
  const shown = items.filter((i) => i.label.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[85vh] max-w-md overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{tab === "outside" ? "Choose a building" : "Choose a floor"}</DialogTitle>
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
