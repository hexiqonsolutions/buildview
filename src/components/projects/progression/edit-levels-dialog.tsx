"use client";

import { useCallback, useEffect, useState, useTransition } from "react";
import { ArrowDown, ArrowUp, Check, Loader2, Pencil, Plus, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { addLevel, deleteLevel, getBuildingLevels, quickSetupBuildingLevels, updateLevel, type BuildingLevels } from "@/lib/actions/levels";
import { LEVEL_RANK, LEVEL_TYPES, LEVEL_TYPE_LABELS, guessLevelType, type LevelType } from "@/lib/progression/levels";
import { cn } from "@/lib/utils";

const selectCls =
  "h-10 rounded-lg border border-input bg-background px-2 text-sm text-slate-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#4d7c0f]/40 dark:text-white";

const TYPE_TONE: Record<LevelType, string> = {
  basement: "bg-stone-200 text-stone-800 dark:bg-stone-800 dark:text-stone-200",
  stilt: "bg-sky-100 text-sky-900 dark:bg-sky-900/40 dark:text-sky-100",
  ground: "bg-lime-100 text-lime-900 dark:bg-lime-900/40 dark:text-lime-100",
  podium: "bg-indigo-100 text-indigo-900 dark:bg-indigo-900/40 dark:text-indigo-100",
  typical: "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200",
  refuge: "bg-amber-100 text-amber-900 dark:bg-amber-900/40 dark:text-amber-100",
  terrace: "bg-emerald-100 text-emerald-900 dark:bg-emerald-900/40 dark:text-emerald-100",
};

/**
 * Levels of each building (staff / Client Admin): basements, stilt, ground,
 * podiums, floors, refuge floors, terrace. A level's type picks its
 * checklists; shown top floor first, like the building.
 */
export function EditLevelsDialog({
  projectId,
  open,
  onOpenChange,
  onChanged,
}: {
  projectId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onChanged: () => void;
}) {
  const [buildings, setBuildings] = useState<BuildingLevels[] | null>(null);
  const [buildingId, setBuildingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const [addName, setAddName] = useState("");
  const [addType, setAddType] = useState<LevelType>("typical");
  const [addTypeTouched, setAddTypeTouched] = useState(false);
  const [quickOpen, setQuickOpen] = useState(false);

  const load = useCallback(async () => {
    const r = await getBuildingLevels(projectId);
    if (!r.ok) {
      setError(r.error);
      return;
    }
    setBuildings(r.data);
    setBuildingId((cur) => (cur && r.data.some((b) => b.id === cur) ? cur : (r.data[0]?.id ?? null)));
  }, [projectId]);

  useEffect(() => {
    if (open) {
      setError(null);
      setNote(null);
      void load();
    }
  }, [open, load]);

  const building = buildings?.find((b) => b.id === buildingId) ?? null;
  const levels = building?.levels ?? [];
  const topFirst = [...levels].reverse();

  function run(id: string | null, fn: () => Promise<{ ok: boolean; error?: string }>, done?: string) {
    setError(null);
    setNote(null);
    setBusyId(id);
    start(async () => {
      const r = await fn();
      setBusyId(null);
      if (!r.ok) {
        setError(r.error ?? "Something went wrong.");
        return;
      }
      if (done) setNote(done);
      await load();
      onChanged();
    });
  }

  // Can a level move up / down? Only within its own type group.
  const canMove = (i: number, dir: "up" | "down") => {
    const j = dir === "up" ? i + 1 : i - 1;
    const a = levels[i];
    const b = levels[j];
    return Boolean(a && b && LEVEL_RANK[a.levelType] === LEVEL_RANK[b.levelType]);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Edit levels</DialogTitle>
          <DialogDescription>
            Basements, parking, podiums, floors and terrace. Each level&apos;s type picks its checklist; work already recorded carries over.
          </DialogDescription>
        </DialogHeader>

        {!buildings ? (
          error ? (
            <p role="alert" className="text-sm text-red-700 dark:text-red-300">{error}</p>
          ) : (
            <div className="flex h-32 items-center justify-center text-slate-500">
              <Loader2 className="h-5 w-5 animate-spin" aria-label="Loading levels" />
            </div>
          )
        ) : buildings.length === 0 ? (
          <p className="text-sm text-slate-600 dark:text-slate-300">Add a building to the project first.</p>
        ) : (
          <div className="space-y-4">
            {buildings.length > 1 ? (
              <div role="tablist" aria-label="Building" className="flex flex-wrap gap-1 rounded-xl bg-slate-100 p-1 dark:bg-slate-800">
                {buildings.map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    role="tab"
                    aria-selected={b.id === buildingId}
                    onClick={() => {
                      setBuildingId(b.id);
                      setRenaming(null);
                      setRemoving(null);
                    }}
                    className={cn(
                      "min-h-10 flex-1 rounded-lg px-3 text-sm font-medium transition-colors",
                      b.id === buildingId ? "bg-white text-slate-900 shadow-sm dark:bg-slate-950 dark:text-white" : "text-slate-600 dark:text-slate-300"
                    )}
                  >
                    {b.name} <span className="tabular-nums text-slate-500">{b.levels.length}</span>
                  </button>
                ))}
              </div>
            ) : null}

            {/* Quick setup */}
            {building ? (
              <QuickSetup
                key={building.id}
                open={quickOpen || levels.length === 0}
                onToggle={() => setQuickOpen((o) => !o)}
                busy={pending && busyId === "quick"}
                hasLevels={levels.length > 0}
                onApply={(input) =>
                  run(
                    "quick",
                    async () => {
                      const r = await quickSetupBuildingLevels({ projectId, buildingId: building.id, ...input });
                      if (r.ok) setNote(`${r.data.created} added, ${r.data.updated} updated.`);
                      return r;
                    }
                  )
                }
              />
            ) : null}

            {/* Levels, top first */}
            {building && levels.length > 0 ? (
              <ol className="divide-y divide-slate-100 rounded-xl border border-slate-200 dark:divide-slate-800 dark:border-slate-800" aria-label={`${building.name} levels, top first`}>
                {topFirst.map((l) => {
                  const i = levels.findIndex((x) => x.id === l.id);
                  const busy = pending && busyId === l.id;
                  return (
                    <li key={l.id} className="flex flex-wrap items-center gap-2 px-3 py-2">
                      {renaming?.id === l.id ? (
                        <form
                          className="flex min-w-0 flex-1 items-center gap-1"
                          onSubmit={(e) => {
                            e.preventDefault();
                            const name = renaming.name.trim();
                            setRenaming(null);
                            if (name && name !== l.name) run(l.id, () => updateLevel({ projectId, floorId: l.id, name }));
                          }}
                        >
                          <Input
                            autoFocus
                            value={renaming.name}
                            onChange={(e) => setRenaming({ id: l.id, name: e.target.value })}
                            aria-label="Level name"
                            className="h-10 min-w-0 flex-1"
                            maxLength={60}
                          />
                          <Button type="submit" size="icon" variant="ghost" aria-label="Save name">
                            <Check className="h-4 w-4" />
                          </Button>
                          <Button type="button" size="icon" variant="ghost" aria-label="Cancel" onClick={() => setRenaming(null)}>
                            <X className="h-4 w-4" />
                          </Button>
                        </form>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setRenaming({ id: l.id, name: l.name })}
                          className="group flex min-h-10 min-w-0 flex-1 items-center gap-2 text-left"
                          aria-label={`Rename ${l.name}`}
                        >
                          <span className="truncate text-[15px] font-medium text-slate-900 dark:text-white">{l.name}</span>
                          <Pencil className="h-3.5 w-3.5 shrink-0 text-slate-400 opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100" aria-hidden />
                        </button>
                      )}
                      <select
                        value={l.levelType}
                        aria-label={`Type of ${l.name}`}
                        disabled={busy}
                        onChange={(e) => run(l.id, () => updateLevel({ projectId, floorId: l.id, levelType: e.target.value }), `${l.name} is now ${LEVEL_TYPE_LABELS[e.target.value as LevelType]}.`)}
                        className={cn(selectCls, "font-medium", TYPE_TONE[l.levelType])}
                      >
                        {LEVEL_TYPES.map((t) => (
                          <option key={t} value={t}>
                            {LEVEL_TYPE_LABELS[t]}
                          </option>
                        ))}
                      </select>
                      <div className="flex items-center">
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          aria-label={`Move ${l.name} up`}
                          disabled={busy || !canMove(i, "up")}
                          onClick={() => run(l.id, () => updateLevel({ projectId, floorId: l.id, move: "up" }))}
                        >
                          <ArrowUp className="h-4 w-4" />
                        </Button>
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          aria-label={`Move ${l.name} down`}
                          disabled={busy || !canMove(i, "down")}
                          onClick={() => run(l.id, () => updateLevel({ projectId, floorId: l.id, move: "down" }))}
                        >
                          <ArrowDown className="h-4 w-4" />
                        </Button>
                        {removing === l.id ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="destructive"
                            onClick={() => {
                              setRemoving(null);
                              run(l.id, () => deleteLevel({ projectId, floorId: l.id }), `${l.name} removed.`);
                            }}
                          >
                            Remove
                          </Button>
                        ) : (
                          <Button type="button" size="icon" variant="ghost" aria-label={`Remove ${l.name}`} disabled={busy} onClick={() => setRemoving(l.id)}>
                            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4 text-slate-500" />}
                          </Button>
                        )}
                      </div>
                      {removing === l.id ? (
                        <p className="w-full text-xs text-red-700 dark:text-red-300">
                          Removes {l.name} and hides its checklists from progress. Tap Remove to confirm.{" "}
                          <button type="button" className="underline" onClick={() => setRemoving(null)}>
                            Keep it
                          </button>
                        </p>
                      ) : null}
                    </li>
                  );
                })}
              </ol>
            ) : null}

            {/* Add one level */}
            {building ? (
              <form
                className="flex flex-wrap items-end gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  const name = addName.trim();
                  if (!name) return;
                  run(
                    "add",
                    async () => {
                      const r = await addLevel({ projectId, buildingId: building.id, name, levelType: addType });
                      if (r.ok) {
                        setAddName("");
                        setAddTypeTouched(false);
                        setAddType("typical");
                      }
                      return r;
                    },
                    `${name} added.`
                  );
                }}
              >
                <label className="min-w-0 flex-1 text-sm">
                  <span className="mb-1 block font-medium text-slate-700 dark:text-slate-200">Add a level</span>
                  <Input
                    value={addName}
                    onChange={(e) => {
                      setAddName(e.target.value);
                      if (!addTypeTouched) setAddType(guessLevelType(e.target.value));
                    }}
                    placeholder="e.g. B3, Podium 2, Floor 21"
                    className="h-10"
                    maxLength={60}
                  />
                </label>
                <select
                  value={addType}
                  aria-label="Type of the new level"
                  onChange={(e) => {
                    setAddType(e.target.value as LevelType);
                    setAddTypeTouched(true);
                  }}
                  className={selectCls}
                >
                  {LEVEL_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {LEVEL_TYPE_LABELS[t]}
                    </option>
                  ))}
                </select>
                <Button type="submit" disabled={!addName.trim() || (pending && busyId === "add")}>
                  {pending && busyId === "add" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
                  Add
                </Button>
              </form>
            ) : null}

            <div aria-live="polite" className="min-h-5 text-sm">
              {error ? <p className="text-red-700 dark:text-red-300">{error}</p> : note ? <p className="text-[#3f5d12] dark:text-lime-300">{note}</p> : null}
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

type QuickInput = { basements: number; stilt: boolean; ground: boolean; podiums: number; floors: number; refuge: number[]; terrace: boolean };

function QuickSetup({
  open,
  onToggle,
  busy,
  hasLevels,
  onApply,
}: {
  open: boolean;
  onToggle: () => void;
  busy: boolean;
  hasLevels: boolean;
  onApply: (input: QuickInput) => void;
}) {
  const [basements, setBasements] = useState("0");
  const [stilt, setStilt] = useState(false);
  const [ground, setGround] = useState(true);
  const [podiums, setPodiums] = useState("0");
  const [floors, setFloors] = useState("");
  const [refuge, setRefuge] = useState("");
  const [terrace, setTerrace] = useState(true);

  const num = (v: string, max: number) => Math.max(0, Math.min(max, Math.floor(Number(v) || 0)));
  const refugeList = refuge
    .split(/[\s,]+/)
    .map((x) => Number(x))
    .filter((x) => Number.isInteger(x) && x >= 1);
  const total = num(basements, 10) + (stilt ? 1 : 0) + (ground ? 1 : 0) + num(podiums, 10) + num(floors, 150) + (terrace ? 1 : 0);

  if (!open) {
    return (
      <button type="button" onClick={onToggle} className="text-sm font-medium text-slate-700 underline-offset-2 hover:underline dark:text-slate-200">
        Quick setup: basements, parking, podiums, floors…
      </button>
    );
  }

  const field = "h-10 w-20 rounded-lg border border-input bg-background px-2 text-base tabular-nums";
  const check = "flex min-h-10 items-center gap-2 text-sm text-slate-700 dark:text-slate-200";
  return (
    <form
      className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-900"
      onSubmit={(e) => {
        e.preventDefault();
        onApply({
          basements: num(basements, 10),
          stilt,
          ground,
          podiums: num(podiums, 10),
          floors: num(floors, 150),
          refuge: [...new Set(refugeList.filter((x) => x <= num(floors, 150)))].slice(0, 20),
          terrace,
        });
      }}
    >
      <div className="flex items-center justify-between">
        <p className="text-sm font-semibold text-slate-900 dark:text-white">Quick setup</p>
        {hasLevels ? (
          <button type="button" onClick={onToggle} className="text-sm text-slate-500 underline-offset-2 hover:underline">
            Close
          </button>
        ) : null}
      </div>
      <div className="grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-3">
        <label className="text-sm text-slate-700 dark:text-slate-200">
          <span className="mb-1 block">Basements</span>
          <input type="number" inputMode="numeric" min={0} max={10} value={basements} onChange={(e) => setBasements(e.target.value)} className={field} />
        </label>
        <label className="text-sm text-slate-700 dark:text-slate-200">
          <span className="mb-1 block">Podium levels</span>
          <input type="number" inputMode="numeric" min={0} max={10} value={podiums} onChange={(e) => setPodiums(e.target.value)} className={field} />
        </label>
        <label className="text-sm text-slate-700 dark:text-slate-200">
          <span className="mb-1 block">Floors above</span>
          <input type="number" inputMode="numeric" min={0} max={150} value={floors} onChange={(e) => setFloors(e.target.value)} placeholder="0" className={field} />
        </label>
        <label className={check}>
          <input type="checkbox" checked={stilt} onChange={(e) => setStilt(e.target.checked)} className="h-4 w-4 accent-[#4d7c0f]" />
          Stilt / parking
        </label>
        <label className={check}>
          <input type="checkbox" checked={ground} onChange={(e) => setGround(e.target.checked)} className="h-4 w-4 accent-[#4d7c0f]" />
          Ground floor
        </label>
        <label className={check}>
          <input type="checkbox" checked={terrace} onChange={(e) => setTerrace(e.target.checked)} className="h-4 w-4 accent-[#4d7c0f]" />
          Terrace
        </label>
      </div>
      <label className="block text-sm text-slate-700 dark:text-slate-200">
        <span className="mb-1 block">Refuge floors (floor numbers)</span>
        <input value={refuge} onChange={(e) => setRefuge(e.target.value)} placeholder="e.g. 7, 14" className="h-10 w-full rounded-lg border border-input bg-background px-2 text-base" />
      </label>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-slate-500">
          {total} levels. Levels with the same name keep their work; nothing is removed.
        </p>
        <Button type="submit" disabled={busy || total === 0}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
          {hasLevels ? "Apply" : "Create levels"}
        </Button>
      </div>
    </form>
  );
}
