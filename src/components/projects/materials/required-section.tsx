"use client";

import { useMemo, useState, type FormEvent } from "react";
import { Calculator, ChevronDown, FileSpreadsheet, Loader2, Pencil, Plus } from "lucide-react";
import { saveMaterialPlans, type MaterialsView, type MaterialView } from "@/lib/actions/materials";
import type { MaterialRef } from "@/lib/validations/materials";
import { MATERIAL_CATALOG, MATERIAL_STAGES, STAGE_LABELS, type MaterialStage } from "@/lib/materials/catalog";
import { MAX_IMPORT_ROWS, parseRequired } from "@/lib/materials/import";
import { formatQty, requiredFor, stockOf, type PlanRow, type Required } from "@/lib/materials/stock";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FloorSelect, FormError, parseQuantity, StageSelect } from "@/components/projects/materials/form-parts";
import { CalculateDialog } from "@/components/projects/materials/calculate-dialog";
import { MaterialPicker, pickExisting, type PickedMaterial } from "@/components/projects/materials/material-picker";
import { cn } from "@/lib/utils";

type Saved = (view: MaterialsView, message: string) => void;
type Editing = { material: MaterialView | null; line: PlanRow | null };

export function RequiredSection({ projectId, view, onSaved }: { projectId: string; view: MaterialsView; onSaved: Saved }) {
  const [editing, setEditing] = useState<Editing | null>(null);
  const [importing, setImporting] = useState(false);
  const [calculating, setCalculating] = useState(false);
  const rows = useMemo(
    () => view.materials.filter((m) => m.plans.length > 0).map((m) => ({ m, r: requiredFor(m.plans, m.usage, stockOf(m.totals)) })),
    [view.materials]
  );

  return (
    <div className="space-y-4">
      {view.canManage || view.canCalculate ? (
        <div className="flex flex-wrap gap-2">
          {view.canCalculate ? (
            <Button className="h-11 bg-slate-900 text-white hover:bg-slate-800 dark:bg-white dark:text-slate-900 dark:hover:bg-slate-100" onClick={() => setCalculating(true)}>
              <Calculator aria-hidden />
              Calculate from drawings
            </Button>
          ) : null}
          {view.canManage ? (
            <>
              <Button variant="outline" className="h-11" onClick={() => setEditing({ material: null, line: null })}>
                <Plus aria-hidden />
                Add required quantity
              </Button>
              <Button variant="outline" className="h-11" onClick={() => setImporting(true)}>
                <FileSpreadsheet aria-hidden />
                Import from Excel
              </Button>
            </>
          ) : null}
        </div>
      ) : null}
      {rows.length === 0 ? (
        <p className="rounded-xl border border-dashed border-slate-300 px-4 py-8 text-center text-sm text-slate-500 dark:border-slate-700 dark:text-slate-400">
          No required quantities yet.{" "}
          {view.canCalculate
            ? "Calculate them from your drawings to see what is left to order and where use goes over."
            : view.canManage
              ? "Add them from your BOQ to see what is left to order and where use goes over."
              : "The site team adds them."}
        </p>
      ) : (
        MATERIAL_STAGES.map((s) => {
          const own = rows.filter((x) => x.m.category === s.key);
          return own.length ? (
            <section key={s.key} aria-label={s.label} className="space-y-2">
              <h4 className="text-sm font-semibold text-slate-900 dark:text-white">{s.label}</h4>
              <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-950">
                {own.map(({ m, r }) => (
                  <RequiredRow key={m.id} material={m} required={r} view={view} onEdit={(line) => setEditing({ material: m, line })} />
                ))}
              </ul>
            </section>
          ) : null;
        })
      )}
      {editing ? <PlanDialog projectId={projectId} view={view} editing={editing} onClose={() => setEditing(null)} onSaved={onSaved} /> : null}
      {calculating ? <CalculateDialog projectId={projectId} view={view} onClose={() => setCalculating(false)} onSaved={onSaved} /> : null}
      {importing ? <ImportDialog projectId={projectId} view={view} onClose={() => setImporting(false)} onSaved={onSaved} /> : null}
    </div>
  );
}

function RequiredRow({ material: m, required: r, view, onEdit }: { material: MaterialView; required: Required; view: MaterialsView; onEdit: (line: PlanRow) => void }) {
  const floor = new Map(view.floors.map((f) => [f.id, f.label]));
  const share = r.planned > 0 ? Math.min(100, (r.used / r.planned) * 100) : 0;
  const figures: [string, number][] = [
    ["Required", r.planned],
    [m.returnable ? "Out with teams" : "Used", r.used],
    ["In stock", stockOf(m.totals)],
    ["To order", r.toOrder],
  ];
  return (
    <li>
      <details className="group">
        <summary className="cursor-pointer list-none space-y-2 px-4 py-3 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
          <div className="flex items-center justify-between gap-3">
            <span className="text-sm font-semibold text-slate-900 dark:text-white">
              {m.name} <span className="font-normal text-slate-500 dark:text-slate-400">({m.unit})</span>
            </span>
            <span className="flex shrink-0 items-center gap-2">
              {r.over > 0 ? <OverPill over={r.over} unit={m.unit} /> : null}
              <ChevronDown className="h-4 w-4 text-slate-400 transition-transform group-open:rotate-180 motion-reduce:transition-none" aria-hidden />
            </span>
          </div>
          <dl className="grid grid-cols-2 gap-x-4 gap-y-1 sm:grid-cols-4">
            {figures.map(([label, value]) => (
              <div key={label}>
                <dt className="text-xs text-slate-500 dark:text-slate-400">{label}</dt>
                <dd className={cn("text-sm tabular-nums text-slate-900 dark:text-white", label === "To order" && "font-semibold")}>{formatQty(value)}</dd>
              </div>
            ))}
          </dl>
          <div className="h-1.5 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800" aria-hidden>
            <div className={cn("h-full rounded-full", r.over > 0 ? "bg-red-500" : "bg-slate-900 dark:bg-lime-400")} style={{ width: `${share}%` }} />
          </div>
        </summary>
        <ul className="space-y-1 px-4 pb-3">
          {r.lines.map((l) => (
            <li key={`${l.stage}|${l.floorId ?? ""}`} className="flex min-h-11 items-center justify-between gap-3 rounded-lg bg-slate-50 py-1 pl-3 pr-1 text-sm dark:bg-slate-900">
              <span className="text-slate-700 dark:text-slate-300">
                {STAGE_LABELS[l.stage]} · {l.floorId ? (floor.get(l.floorId) ?? "Removed floor") : "Whole project"}
              </span>
              <span className="flex items-center gap-2">
                <span className={cn("tabular-nums", l.over > 0 ? "font-semibold text-red-700 dark:text-red-300" : "text-slate-900 dark:text-white")}>
                  {formatQty(l.used)} of {formatQty(l.quantity)}
                  {l.over > 0 ? ` · ${formatQty(l.over)} over` : ""}
                </span>
                {view.canManage ? (
                  <Button variant="ghost" size="icon" className="h-11 w-11 sm:h-9 sm:w-9" aria-label={`Edit ${m.name}, ${STAGE_LABELS[l.stage]}`} onClick={() => onEdit(l)}>
                    <Pencil aria-hidden />
                  </Button>
                ) : (
                  <span className="w-2" />
                )}
              </span>
            </li>
          ))}
          {r.unplannedUse > 0 ? (
            <li className="px-3 pt-1 text-sm text-amber-800 dark:text-amber-200">{formatQty(r.unplannedUse, m.unit)} was used in stages or floors with no required quantity.</li>
          ) : null}
        </ul>
      </details>
    </li>
  );
}

function OverPill({ over, unit }: { over: number; unit: string }) {
  return <span className="rounded-full bg-red-100 px-2 py-0.5 text-xs font-medium text-red-900 dark:bg-red-900/40 dark:text-red-100">{formatQty(over, unit)} over</span>;
}

function PlanDialog({ projectId, view, editing, onClose, onSaved }: { projectId: string; view: MaterialsView; editing: Editing; onClose: () => void; onSaved: Saved }) {
  const { line } = editing;
  const [picked, setPicked] = useState<PickedMaterial | null>(editing.material ? pickExisting(editing.material) : null);
  const [quantity, setQuantity] = useState(line ? String(line.quantity) : "");
  const [stage, setStage] = useState<string>(line?.stage ?? "structure");
  const [floorId, setFloorId] = useState(line?.floorId ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const existing = !line && picked?.existing?.plans.find((p) => p.stage === stage && (p.floorId ?? "") === floorId);

  async function save(value: number | null) {
    if (!picked) return setError("Choose a material.");
    if (value == null) return setError("Enter the quantity.");
    setBusy(true);
    setError(null);
    try {
      const r = await saveMaterialPlans({ projectId, rows: [{ material: picked.ref, stage, floorId: floorId || null, quantity: value }] });
      if (!r.ok) return setError(r.error);
      onSaved(r.data, value === 0 ? `Removed the required quantity for ${picked.name}.` : `Required quantity saved for ${picked.name}.`);
      onClose();
    } catch {
      setError("Could not save. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent className="max-h-[94dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{line ? `${picked?.name}: required quantity` : "Add required quantity"}</DialogTitle>
          <DialogDescription>
            {line ? `${STAGE_LABELS[line.stage]} · ${view.floors.find((f) => f.id === line.floorId)?.label ?? "Whole project"}` : "How much this project needs, including wastage."}
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            void save(parseQuantity(quantity));
          }}
        >
          {line ? null : (
            <MaterialPicker
              materials={view.materials}
              value={picked}
              onChange={(next) => {
                setPicked(next);
                if (next) setStage(next.category);
              }}
            />
          )}
          <Field label={picked ? `Quantity (${picked.unit})` : "Quantity"} hint={existing ? `Replaces the current ${formatQty(existing.quantity, picked?.unit)}.` : undefined}>
            {(id) => <Input id={id} type="number" inputMode="decimal" step="0.001" min={0.001} required value={quantity} onChange={(e) => setQuantity(e.target.value)} className="h-11" />}
          </Field>
          {line ? null : (
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Stage">{(id) => <StageSelect id={id} value={stage} onChange={setStage} />}</Field>
              <Field label="Floor">{(id) => <FloorSelect id={id} value={floorId} floors={view.floors} emptyLabel="Whole project" onChange={setFloorId} />}</Field>
            </div>
          )}
          <FormError message={error} />
          <div className="flex flex-col gap-2 sm:flex-row-reverse">
            <Button type="submit" disabled={busy} className="h-11 bg-slate-900 text-white hover:bg-slate-800 dark:bg-white dark:text-slate-900 dark:hover:bg-slate-100">
              {busy ? <Loader2 className="animate-spin" aria-hidden /> : null}
              Save quantity
            </Button>
            {line ? (
              <Button type="button" variant="outline" disabled={busy} className="h-11" onClick={() => void save(0)}>
                Remove
              </Button>
            ) : null}
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

const SAMPLE = "Material\tQuantity\tUnit\tStage\tFloor\nCement\t96\tbag\tStructure\t";

function ImportDialog({ projectId, view, onClose, onSaved }: { projectId: string; view: MaterialsView; onClose: () => void; onSaved: Saved }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const parsed = useMemo(() => parseRequired(text, view.materials, view.floors), [text, view.materials, view.floors]);
  const { rows, errors } = parsed;
  const tooMany = rows.length > MAX_IMPORT_ROWS;

  async function readFile(file: File | undefined) {
    if (!file) return;
    setError(null);
    if (!/\.(csv|txt|tsv)$/i.test(file.name)) return setError("Excel files can't be read directly. Copy the rows in Excel and paste them here, or save the sheet as CSV.");
    if (file.size > 1024 * 1024) return setError("This file is too large. Use up to 1 MB.");
    setText(await file.text());
  }

  async function save() {
    setBusy(true);
    setError(null);
    try {
      const refOf = (r: (typeof rows)[number]): MaterialRef => {
        const own = view.materials.find((m) => m.name.toLowerCase() === r.name.toLowerCase());
        if (own) return { materialId: own.id };
        const item = MATERIAL_CATALOG.find((m) => m.name.toLowerCase() === r.name.toLowerCase());
        if (item) return { catalogKey: item.key, unit: r.unit };
        // One category per new material, even when it is listed under two stages.
        const category = rows.find((x) => x.name.toLowerCase() === r.name.toLowerCase())?.stage as MaterialStage;
        return { name: r.name, unit: r.unit, category, returnable: false };
      };
      const result = await saveMaterialPlans({ projectId, rows: rows.map((r) => ({ material: refOf(r), stage: r.stage, floorId: r.floorId, quantity: r.quantity })) });
      if (!result.ok) return setError(result.error);
      onSaved(result.data, `${rows.length} required ${rows.length === 1 ? "quantity" : "quantities"} saved.`);
      onClose();
    } catch {
      setError("Could not save. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent className="max-h-[94dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Import required quantities</DialogTitle>
          <DialogDescription>
            Copy the rows from your Excel BOQ and paste them below. Columns: Material, Quantity, Unit, Stage, Floor. Leave Floor empty for the whole project.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <Field label="Rows from Excel">
            {(id) => <Textarea id={id} rows={6} value={text} onChange={(e) => setText(e.target.value)} placeholder={SAMPLE.replace(/\t/g, "   ")} className="whitespace-pre font-mono text-sm" spellCheck={false} />}
          </Field>
          <Field label="Or choose a CSV file" optional>
            {(id) => <Input id={id} type="file" accept=".csv,.tsv,.txt" className="h-11" onChange={(e) => void readFile(e.target.files?.[0])} />}
          </Field>
          {errors.length ? (
            <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-100">
              <p className="font-medium">
                {errors.length} {errors.length === 1 ? "row needs" : "rows need"} fixing
              </p>
              <ul className="mt-1 max-h-40 space-y-0.5 overflow-y-auto">
                {errors.slice(0, 50).map((e) => (
                  <li key={`${e.line}-${e.message}`}>
                    {e.line ? `Row ${e.line}: ` : ""}
                    {e.message}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          {rows.length ? (
            <div className="max-h-64 overflow-auto rounded-lg border border-slate-200 dark:border-slate-700">
              <table className="w-full text-left text-sm">
                <thead className="sticky top-0 bg-slate-50 text-xs text-slate-600 dark:bg-slate-900 dark:text-slate-300">
                  <tr>
                    {["Material", "Quantity", "Stage", "Floor"].map((h) => (
                      <th key={h} scope="col" className={cn("px-3 py-2 font-medium", h === "Quantity" && "text-right")}>
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {rows.map((r) => (
                    <tr key={r.line}>
                      <td className="px-3 py-2">
                        {r.name}
                        {r.isNew ? <span className="ml-2 text-xs text-slate-500 dark:text-slate-400">new material</span> : null}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{formatQty(r.quantity, r.unit)}</td>
                      <td className="px-3 py-2">{STAGE_LABELS[r.stage]}</td>
                      <td className="px-3 py-2">{r.floorLabel}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
          {rows.length ? <p className="text-sm text-slate-600 dark:text-slate-300">Where the same material, stage and floor already has a quantity, the new one replaces it.</p> : null}
          <FormError message={error} />
          <Button disabled={busy || rows.length === 0 || tooMany} onClick={() => void save()} className="h-11 w-full bg-slate-900 text-white hover:bg-slate-800 sm:w-auto dark:bg-white dark:text-slate-900 dark:hover:bg-slate-100">
            {busy ? <Loader2 className="animate-spin" aria-hidden /> : null}
            {rows.length ? `Save ${rows.length} ${rows.length === 1 ? "row" : "rows"}${errors.length ? `, skip ${errors.length}` : ""}` : "Save rows"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
