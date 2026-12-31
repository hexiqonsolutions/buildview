"use client";

import { useMemo, useState } from "react";
import { Plus, Search } from "lucide-react";
import type { MaterialView } from "@/lib/actions/materials";
import type { MaterialRef } from "@/lib/validations/materials";
import { MATERIAL_CATALOG, MATERIAL_UNITS, STAGE_LABELS, type MaterialStage, type MaterialUnit } from "@/lib/materials/catalog";
import { formatQty, stockOf } from "@/lib/materials/stock";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field, selectClass, StageSelect } from "@/components/projects/materials/form-parts";

/** The chosen material, whether it is already in the project or not. */
export type PickedMaterial = {
  ref: MaterialRef;
  name: string;
  unit: string;
  category: MaterialStage;
  /** null = new to this project. */
  existing: MaterialView | null;
};

export const pickExisting = (m: MaterialView): PickedMaterial => ({ ref: { materialId: m.id }, name: m.name, unit: m.unit, category: m.category, existing: m });

const MAX_RESULTS = 30;

/**
 * Search the project's materials first, then the standard list, then offer to
 * add a new one. With `only`, limits to those materials (e.g. what is in stock).
 */
export function MaterialPicker({ materials, only, emptyText, value, onChange }: {
  materials: MaterialView[];
  only?: MaterialView[];
  emptyText?: string;
  value: PickedMaterial | null;
  onChange: (value: PickedMaterial | null) => void;
}) {
  const [query, setQuery] = useState("");
  const q = query.trim().replace(/\s+/g, " ").toLowerCase();

  const options = useMemo(() => {
    const inProject: PickedMaterial[] = (only ?? materials).map(pickExisting);
    const names = new Set(materials.map((m) => m.name.toLowerCase()));
    const standard: PickedMaterial[] = only
      ? []
      : MATERIAL_CATALOG.filter((m) => !names.has(m.name.toLowerCase())).map((m) => ({
          ref: { catalogKey: m.key, unit: m.unit },
          name: m.name,
          unit: m.unit,
          category: m.category,
          existing: null,
        }));
    const words = q.split(" ").filter(Boolean);
    return [...inProject, ...standard].filter((o) => {
      const text = `${o.name} ${STAGE_LABELS[o.category]}`.toLowerCase();
      return words.every((w) => text.includes(w));
    });
  }, [materials, only, q]);
  const canAdd = !only && q.length > 1 && !options.some((o) => o.name.toLowerCase() === q);

  if (value) {
    return (
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 py-1.5 pl-3 pr-1.5 dark:border-slate-700 dark:bg-slate-900">
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-slate-900 dark:text-white">{value.name}</p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {value.existing ? `${formatQty(stockOf(value.existing.totals), value.unit)} in stock` : "New to this project"}
            </p>
          </div>
          <Button type="button" variant="ghost" className="h-11" onClick={() => onChange(null)}>
            Change
          </Button>
        </div>
        {!value.existing ? <NewMaterialFields value={value} onChange={onChange} /> : null}
      </div>
    );
  }

  return (
    <Field label="Material">
      {(id) => (
        <div>
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden />
            <Input id={id} value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search, e.g. cement" autoComplete="off" className="h-11 pl-9" />
          </div>
          <ul className="mt-2 max-h-56 divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-200 dark:divide-slate-800 dark:border-slate-700">
            {options.slice(0, MAX_RESULTS).map((o) => (
              <li key={o.existing?.id ?? o.name}>
                <button type="button" onClick={() => onChange(o)} className="flex min-h-11 w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm hover:bg-slate-50 focus-visible:bg-slate-100 focus-visible:outline-hidden dark:hover:bg-slate-800 dark:focus-visible:bg-slate-800">
                  <span className="font-medium text-slate-900 dark:text-white">{o.name}</span>
                  <span className="shrink-0 text-xs text-slate-500 dark:text-slate-400">
                    {o.existing ? `${formatQty(stockOf(o.existing.totals), o.unit)} in stock` : STAGE_LABELS[o.category]}
                  </span>
                </button>
              </li>
            ))}
            {canAdd ? (
              <li>
                <button
                  type="button"
                  onClick={() => {
                    const name = query.trim().replace(/\s+/g, " ").slice(0, 120);
                    onChange({ ref: { name, unit: "nos", category: "site", returnable: false }, name, unit: "nos", category: "site", existing: null });
                  }}
                  className="flex min-h-11 w-full items-center gap-2 px-3 py-2 text-left text-sm font-medium text-slate-900 hover:bg-slate-50 focus-visible:bg-slate-100 focus-visible:outline-hidden dark:text-white dark:hover:bg-slate-800"
                >
                  <Plus className="h-4 w-4 shrink-0" aria-hidden />
                  Add &ldquo;{query.trim()}&rdquo; as a new material
                </button>
              </li>
            ) : null}
            {options.length === 0 && !canAdd ? (
              <li className="px-3 py-3 text-sm text-slate-500 dark:text-slate-400">{q ? "No match." : (emptyText ?? "No materials yet.")}</li>
            ) : null}
            {options.length > MAX_RESULTS ? (
              <li className="px-3 py-2 text-xs text-slate-500 dark:text-slate-400">Type to see {options.length - MAX_RESULTS} more.</li>
            ) : null}
          </ul>
        </div>
      )}
    </Field>
  );
}

/** Unit (and, for the client's own material, stage) before it joins the project. */
function NewMaterialFields({ value, onChange }: { value: PickedMaterial; onChange: (value: PickedMaterial) => void }) {
  const ref = value.ref;
  if ("materialId" in ref) return null;
  const custom = "name" in ref;
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <Field label="Unit" hint="Can't be changed after the first entry.">
        {(id) => (
          <select id={id} value={value.unit} className={selectClass} onChange={(e) => onChange({ ...value, unit: e.target.value, ref: { ...ref, unit: e.target.value as MaterialUnit } })}>
            {MATERIAL_UNITS.map((u) => (
              <option key={u}>{u}</option>
            ))}
          </select>
        )}
      </Field>
      {custom ? (
        <Field label="Mostly used in">
          {(id) => <StageSelect id={id} value={value.category} onChange={(v) => onChange({ ...value, category: v as MaterialStage, ref: { ...ref, category: v as MaterialStage } })} />}
        </Field>
      ) : null}
      {custom ? (
        <label className="flex min-h-11 items-center gap-2 text-sm text-slate-700 sm:col-span-2 dark:text-slate-300">
          <input type="checkbox" className="h-5 w-5 accent-slate-900 dark:accent-lime-400" checked={ref.returnable} onChange={(e) => onChange({ ...value, ref: { ...ref, returnable: e.target.checked } })} />
          Comes back after use, like props or shuttering
        </label>
      ) : null}
    </div>
  );
}
