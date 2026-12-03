"use client";

import { useEffect, useState, useTransition } from "react";
import { ArrowDown, ArrowUp, Camera, Loader2, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { getEditableList, saveEditedList, type EditableList, type EditablePhase } from "@/lib/actions/checklist-edit";
import { cn } from "@/lib/utils";

type DraftStep = { key: string; id: string | null; title: string; photoExpected: boolean; used: boolean };
type DraftPhase = { number: number; name: string; weight: string; steps: DraftStep[] };

/** What a list's weights are a share of: a floor (Inside), Outside, or Site works. */
const shareOf = (track: string) => (track === "external" || track === "external_floor" ? "Outside" : track === "site" ? "Site works" : "a floor");

let seq = 0;
const k = () => `d${++seq}`;

function toDraft(phases: EditablePhase[]): DraftPhase[] {
  return phases.map((p) => ({
    number: p.number,
    name: p.name,
    weight: String(p.weight),
    steps: p.steps.map((s) => ({ key: k(), id: s.id, title: s.title, photoExpected: s.photoExpected, used: s.used })),
  }));
}

/**
 * Edit steps for this project (staff / Client Admin): rename, reorder, add,
 * remove (hidden when it has recorded work), photo expected, phase weights.
 */
export function EditStepsDialog({
  projectId,
  lists,
  open,
  onOpenChange,
  onSaved,
}: {
  projectId: string;
  lists: { templateId: string; name: string }[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSaved: (message: string) => void;
}) {
  const [templateId, setTemplateId] = useState<string | null>(null);
  const [loaded, setLoaded] = useState<Record<string, { ok: true; data: EditableList } | { ok: false; error: string }>>({});
  const [list, setList] = useState<EditableList | null>(null);
  const [phases, setPhases] = useState<DraftPhase[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [saving, start] = useTransition();

  useEffect(() => {
    if (open) setTemplateId((cur) => cur ?? lists[0]?.templateId ?? null);
  }, [open, lists]);

  // Load every list at once, so each tab can say what it holds (a floor's
  // phases are split across lists, e.g. Structure 30% + Finishing 70%).
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoaded({});
    Promise.all(
      lists.map(async (l) => {
        const r = await getEditableList({ projectId, templateId: l.templateId }).catch(() => ({ ok: false as const, error: "Could not load the list." }));
        return [l.templateId, r] as const;
      })
    ).then((entries) => {
      if (!cancelled) setLoaded(Object.fromEntries(entries));
    });
    return () => {
      cancelled = true;
    };
  }, [open, projectId, lists]);

  useEffect(() => {
    setList(null);
    setError(null);
    const r = templateId ? loaded[templateId] : undefined;
    if (!r) return;
    if (!r.ok) setError(r.error);
    else {
      setList(r.data);
      setPhases(toDraft(r.data.phases));
    }
  }, [loaded, templateId]);

  const others = lists.filter((l) => l.templateId !== templateId).flatMap((l) => {
    const r = loaded[l.templateId];
    return r?.ok ? [{ templateId: l.templateId, name: l.name, phases: r.data.phases.map((p) => p.name) }] : [];
  });

  const weightSum = phases.reduce((s, p) => s + (Number(p.weight) || 0), 0);
  const weightOk = list ? Math.abs(weightSum - list.totalWeight) <= 0.01 : false;
  const emptyTitle = phases.some((p) => p.steps.some((s) => s.title.trim().length < 2));

  const updatePhase = (i: number, patch: Partial<DraftPhase>) => setPhases((ps) => ps.map((p, j) => (j === i ? { ...p, ...patch } : p)));
  const updateStep = (pi: number, si: number, patch: Partial<DraftStep>) =>
    setPhases((ps) => ps.map((p, j) => (j === pi ? { ...p, steps: p.steps.map((s, m) => (m === si ? { ...s, ...patch } : s)) } : p)));
  const moveStep = (pi: number, si: number, d: -1 | 1) =>
    setPhases((ps) =>
      ps.map((p, j) => {
        if (j !== pi) return p;
        const steps = [...p.steps];
        const t = si + d;
        if (t < 0 || t >= steps.length) return p;
        [steps[si], steps[t]] = [steps[t], steps[si]];
        return { ...p, steps };
      })
    );

  function save() {
    if (!list) return;
    setError(null);
    start(async () => {
      const r = await saveEditedList({
        projectId,
        templateId: list.templateId,
        phases: phases.map((p) => ({
          number: p.number,
          name: p.name.trim(),
          weight: Number(p.weight) || 0,
          steps: p.steps.map((s) => ({ id: s.id, title: s.title.trim(), photoExpected: s.photoExpected })),
        })),
      });
      if (!r.ok) {
        setError(r.error);
        return;
      }
      onOpenChange(false);
      onSaved(`Steps saved for this project${r.data.carried ? ` · ${r.data.carried} recorded steps kept` : ""}.`);
    });
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Edit steps</DialogTitle>
          <DialogDescription>
            Changes apply to every floor or building using this list on this project only. Removing a step that has recorded
            work hides it (its history stays).
          </DialogDescription>
        </DialogHeader>

        {lists.length > 1 ? (
          <div role="radiogroup" aria-label="List" className="flex flex-wrap gap-1 rounded-lg bg-slate-100 p-1 text-sm dark:bg-slate-800">
            {lists.map((l) => (
              <button
                key={l.templateId}
                type="button"
                role="radio"
                aria-checked={templateId === l.templateId}
                onClick={() => setTemplateId(l.templateId)}
                className={cn(
                  "min-h-10 rounded-md px-3 py-1.5 text-left font-medium",
                  templateId === l.templateId ? "bg-white text-slate-900 shadow-sm dark:bg-slate-950 dark:text-white" : "text-slate-600 dark:text-slate-300"
                )}
              >
                <span className="block">{l.name}</span>
                {loaded[l.templateId]?.ok ? (
                  <span className="block text-xs font-normal text-slate-500 dark:text-slate-400">
                    {(() => {
                      const d = (loaded[l.templateId] as { ok: true; data: EditableList }).data;
                      return `${d.phases.length} ${d.phases.length === 1 ? "phase" : "phases"} · ${d.totalWeight}% of ${shareOf(d.track)}`;
                    })()}
                  </span>
                ) : null}
              </button>
            ))}
          </div>
        ) : null}

        {!list ? (
          error ? (
            <p role="alert" className="text-sm text-red-600">{error}</p>
          ) : (
            <div className="flex h-32 items-center justify-center text-sm text-slate-500">
              <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> Loading…
            </div>
          )
        ) : (
          <div className="space-y-4">
            <p className={cn("text-sm font-medium tabular-nums", weightOk ? "text-emerald-700 dark:text-emerald-400" : "text-amber-700 dark:text-amber-400")} aria-live="polite">
              This list is {list.totalWeight}% of {shareOf(list.track) === "a floor" ? "each floor" : shareOf(list.track)} · phase weights add up to {Math.round(weightSum * 100) / 100}%{" "}
              {weightOk ? "✓" : `· must be ${list.totalWeight}%`}
            </p>
            {others.map((o) => (
              <p key={o.templateId} className="rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-600 dark:bg-slate-800/60 dark:text-slate-300">
                The other {o.phases.length} {o.phases.length === 1 ? "phase is" : "phases are"} in{" "}
                <button type="button" onClick={() => setTemplateId(o.templateId)} className="font-semibold text-[#3f5d12] underline underline-offset-2 dark:text-lime-300">
                  {o.name}
                </button>
                : {o.phases.slice(0, 4).join(", ")}
                {o.phases.length > 4 ? ` and ${o.phases.length - 4} more` : ""}.
              </p>
            ))}
            {phases.map((phase, pi) => (
              <section key={phase.number} className="rounded-xl border border-slate-200 p-3 dark:border-slate-800">
                <div className="grid grid-cols-[1fr_6rem] gap-2">
                  <Input aria-label="Phase name" value={phase.name} maxLength={80} onChange={(e) => updatePhase(pi, { name: e.target.value })} />
                  <div className="relative">
                    <Input
                      aria-label={`${phase.name} weight`}
                      type="number"
                      min={0}
                      max={100}
                      inputMode="decimal"
                      value={phase.weight}
                      className="pr-7 tabular-nums"
                      onChange={(e) => updatePhase(pi, { weight: e.target.value })}
                    />
                    <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-xs text-slate-400">%</span>
                  </div>
                </div>
                <ul className="mt-3 space-y-2">
                  {phase.steps.map((step, si) => (
                    <li key={step.key} className="flex items-center gap-1.5">
                      <Input aria-label="Step name" value={step.title} maxLength={160} onChange={(e) => updateStep(pi, si, { title: e.target.value })} className="min-w-0 flex-1" />
                      <button
                        type="button"
                        aria-pressed={step.photoExpected}
                        aria-label={`Photo expected for ${step.title}`}
                        title="Photo expected"
                        onClick={() => updateStep(pi, si, { photoExpected: !step.photoExpected })}
                        className={cn("inline-flex h-10 w-10 items-center justify-center rounded-md", step.photoExpected ? "bg-[#4d7c0f]/15 text-[#3f5d12]" : "text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800")}
                      >
                        <Camera className="h-4 w-4" aria-hidden />
                      </button>
                      <button type="button" aria-label="Move up" disabled={si === 0} onClick={() => moveStep(pi, si, -1)} className="inline-flex h-10 w-9 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 disabled:opacity-30 dark:hover:bg-slate-800">
                        <ArrowUp className="h-4 w-4" aria-hidden />
                      </button>
                      <button type="button" aria-label="Move down" disabled={si === phase.steps.length - 1} onClick={() => moveStep(pi, si, 1)} className="inline-flex h-10 w-9 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 disabled:opacity-30 dark:hover:bg-slate-800">
                        <ArrowDown className="h-4 w-4" aria-hidden />
                      </button>
                      <button
                        type="button"
                        aria-label={step.used ? `Hide ${step.title} (has recorded work)` : `Remove ${step.title}`}
                        title={step.used ? "Has recorded work: it will be hidden, history kept" : "Remove"}
                        onClick={() => setPhases((ps) => ps.map((p, j) => (j === pi ? { ...p, steps: p.steps.filter((_, m) => m !== si) } : p)))}
                        className="inline-flex h-10 w-9 items-center justify-center rounded-md text-slate-500 hover:bg-red-50 hover:text-red-700 dark:hover:bg-red-950/40"
                      >
                        <Trash2 className="h-4 w-4" aria-hidden />
                      </button>
                    </li>
                  ))}
                </ul>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="mt-2"
                  onClick={() => updatePhase(pi, { steps: [...phase.steps, { key: k(), id: null, title: "", photoExpected: false, used: false }] })}
                >
                  <Plus aria-hidden /> Add step
                </Button>
              </section>
            ))}
          </div>
        )}

        {error && list ? <p role="alert" className="text-sm text-red-600">{error}</p> : null}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>
            Cancel
          </Button>
          <Button type="button" onClick={save} disabled={saving || !list || !weightOk || emptyTitle}>
            {saving ? <Loader2 className="animate-spin" aria-hidden /> : null} Save for this project
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
