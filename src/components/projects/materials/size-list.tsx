"use client";

import { useState } from "react";
import { Check, ChevronDown, Plus, Trash2, TriangleAlert } from "lucide-react";
import type { MaterialFloor } from "@/lib/materials/server";
import { missingFields, parseLength, typeLabel, unusualFields, WORK, WORK_KINDS, type WorkItem, type WorkKind } from "@/lib/materials/calculator";
import { formatQty } from "@/lib/materials/stock";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field, parseQuantity, selectClass } from "@/components/projects/materials/form-parts";
import { cn } from "@/lib/utils";

export const needsLook = (i: WorkItem) => i.check || missingFields(i).length > 0;

const newItem = (kind: WorkKind): WorkItem => ({
  id: crypto.randomUUID(), kind, type: WORK[kind].types[0].key, label: "", floorIds: [], count: 1,
  length: null, width: null, height: null, tileHeight: null, openings: null, fileId: null, source: null, check: false,
});

/** Every size used in the calculation, grouped by kind of work. */
export function SizeList({ items, floors, fileNames, onChange, onShowFile }: {
  items: WorkItem[];
  floors: MaterialFloor[];
  fileNames: Map<string, string>;
  onChange: (items: WorkItem[]) => void;
  onShowFile: (fileId: string) => void;
}) {
  const [openId, setOpenId] = useState<string | null>(null);
  const [kind, setKind] = useState<WorkKind>("concrete");
  const [onlyLook, setOnlyLook] = useState(false);
  const look = items.filter(needsLook);
  const canConfirm = items.filter((i) => i.check && missingFields(i).length === 0);
  // The open row stays in the list while it is being fixed.
  const shown = onlyLook && look.length ? items.filter((i) => needsLook(i) || i.id === openId) : items;

  return (
    <div className="space-y-5">
      {look.length ? (
        <div className="space-y-2 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100">
          <p className="flex items-start gap-2">
            <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
            <span>
              <span className="font-semibold">
                {look.length} {look.length === 1 ? "size needs" : "sizes need"} a look.
              </span>{" "}
              Compare with the drawing, fill in what is missing and mark it as checked.
            </span>
          </p>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" className="h-11 bg-background text-foreground" aria-pressed={onlyLook} onClick={() => setOnlyLook((v) => !v)}>
              {onlyLook ? "Show all sizes" : "Show only these"}
            </Button>
            {canConfirm.length > 1 ? (
              <Button variant="outline" className="h-11 bg-background text-foreground" onClick={() => onChange(items.map((i) => (missingFields(i).length ? i : { ...i, check: false })))}>
                Mark {canConfirm.length} as checked
              </Button>
            ) : null}
          </div>
        </div>
      ) : null}

      {items.length === 0 ? (
        <p className="rounded-xl border border-dashed border-slate-300 px-4 py-8 text-center text-sm text-slate-500 dark:border-slate-700 dark:text-slate-400">
          No sizes yet. Read them from a drawing, or add the first one below.
        </p>
      ) : null}

      {WORK_KINDS.map((k) => {
        const own = shown.filter((i) => i.kind === k);
        return own.length ? (
          <section key={k} aria-label={WORK[k].label} className="space-y-2">
            <h4 className="text-sm font-semibold text-slate-900 dark:text-white">{WORK[k].label}</h4>
            <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-950">
              {own.map((item) => (
                <SizeRow
                  key={item.id}
                  item={item}
                  floors={floors}
                  fileName={item.fileId ? (fileNames.get(item.fileId) ?? null) : null}
                  open={openId === item.id}
                  onToggle={() => {
                    setOpenId(openId === item.id ? null : item.id);
                    if (item.fileId && openId !== item.id) onShowFile(item.fileId);
                  }}
                  onChange={(next) => onChange(items.map((i) => (i.id === item.id ? next : i)))}
                  onDelete={() => onChange(items.filter((i) => i.id !== item.id))}
                />
              ))}
            </ul>
          </section>
        ) : null;
      })}

      <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
        <Field label="Add a size by hand" className="flex-1">
          {(id) => (
            <select id={id} value={kind} onChange={(e) => setKind(e.target.value as WorkKind)} className={selectClass}>
              {WORK_KINDS.map((k) => (
                <option key={k} value={k}>
                  {WORK[k].add}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Button
          variant="outline"
          className="h-11"
          onClick={() => {
            const item = newItem(kind);
            onChange([...items, item]);
            setOpenId(item.id);
          }}
        >
          <Plus aria-hidden />
          Add
        </Button>
      </div>
    </div>
  );
}

const metres = (n: number | null) => (n == null ? "?" : formatQty(n));

function summary(i: WorkItem): string {
  const sizes = WORK[i.kind].fields.filter((f) => f.required).map((f) => metres(i[f.key]));
  const count = i.count === 1 && sizes.length ? "" : `${i.count} nos`;
  return [sizes.length ? `${sizes.join(" × ")} m` : "", count].filter(Boolean).join(" · ");
}

function SizeRow({ item, floors, fileName, open, onToggle, onChange, onDelete }: {
  item: WorkItem;
  floors: MaterialFloor[];
  fileName: string | null;
  open: boolean;
  onToggle: () => void;
  onChange: (item: WorkItem) => void;
  onDelete: () => void;
}) {
  const missing = missingFields(item);
  const unusual = unusualFields(item);
  const where = item.floorIds.length === 0 ? "Whole project" : item.floorIds.length === 1 ? (floors.find((f) => f.id === item.floorIds[0])?.label ?? "Removed floor") : `${item.floorIds.length} floors`;
  const panelId = `size-${item.id}`;
  return (
    <li>
      <button type="button" aria-expanded={open} aria-controls={panelId} onClick={onToggle} className="flex min-h-14 w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-slate-50 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring dark:hover:bg-slate-900">
        <span className="min-w-0 flex-1">
          <span className="block break-words text-sm font-semibold text-slate-900 dark:text-white">{item.label || typeLabel(item.kind, item.type)}</span>
          <span className="block text-xs tabular-nums text-slate-500 dark:text-slate-400">
            {item.label ? `${typeLabel(item.kind, item.type)} · ` : ""}
            {summary(item)} · {where}
          </span>
        </span>
        {missing.length ? <Pill tone="red">Size missing</Pill> : item.check ? <Pill tone="amber">Check</Pill> : unusual.length ? <Pill tone="amber">Unusual size</Pill> : null}
        <ChevronDown className={cn("h-4 w-4 shrink-0 text-slate-400 transition-transform motion-reduce:transition-none", open && "rotate-180")} aria-hidden />
      </button>
      {open ? (
        <div id={panelId} className="space-y-4 border-t border-slate-100 bg-slate-50 px-4 py-4 dark:border-slate-800 dark:bg-slate-900/60">
          {fileName ? (
            <p className="break-words text-xs text-slate-600 dark:text-slate-300">
              Read from {fileName}
              {item.source ? `, ${item.source}` : ""}
            </p>
          ) : null}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Name" optional>
              {(id) => <Input id={id} value={item.label} maxLength={120} placeholder="e.g. Bedroom 1" onChange={(e) => onChange({ ...item, label: e.target.value })} className="h-11 bg-background" />}
            </Field>
            <Field label="Type">
              {(id) => (
                <select id={id} value={item.type} onChange={(e) => onChange({ ...item, type: e.target.value })} className={selectClass}>
                  {WORK[item.kind].types.map((t) => (
                    <option key={t.key} value={t.key}>
                      {t.label}
                    </option>
                  ))}
                </select>
              )}
            </Field>
            {WORK[item.kind].fields.map((f) => (
              <SizeInput key={f.key} label={f.label} hint={f.hint} optional={!f.required} area={f.key === "openings"} value={item[f.key]} onChange={(v) => onChange({ ...item, [f.key]: v })} />
            ))}
            <CountInput label={item.floorIds.length > 1 ? "How many on each floor" : "How many"} value={item.count} onChange={(count) => onChange({ ...item, count })} />
          </div>
          {WORK[item.kind].fields.length ? <p className="text-xs text-slate-500 dark:text-slate-400">Sizes are in metres. You can also type 12&apos;6&quot; or 150mm.</p> : null}
          {floors.length ? (
            <fieldset className="space-y-1">
              <legend className="text-sm font-medium text-slate-900 dark:text-white">Floors</legend>
              <p className="text-xs text-slate-500 dark:text-slate-400">Tick every floor with this size. Tick none for the whole project.</p>
              <div className="grid max-h-52 gap-x-4 overflow-y-auto rounded-lg border border-slate-200 bg-background px-3 py-1 sm:grid-cols-2 dark:border-slate-700">
                {floors.map((f) => (
                  <label key={f.id} className="flex min-h-11 items-center gap-2.5 text-sm text-slate-800 dark:text-slate-200">
                    <input
                      type="checkbox"
                      className="h-5 w-5 shrink-0 accent-slate-900 dark:accent-lime-400"
                      checked={item.floorIds.includes(f.id)}
                      onChange={(e) => onChange({ ...item, floorIds: e.target.checked ? [...item.floorIds, f.id] : item.floorIds.filter((x) => x !== f.id) })}
                    />
                    {f.label}
                  </label>
                ))}
              </div>
            </fieldset>
          ) : null}
          {unusual.length ? (
            <p className="text-sm text-amber-800 dark:text-amber-200">Unusual: {unusual.join(", ").toLowerCase()}. Check that it is in metres.</p>
          ) : null}
          <div className="flex flex-wrap gap-2">
            {item.check ? (
              <Button variant="outline" className="h-11" disabled={missing.length > 0} onClick={() => onChange({ ...item, check: false })}>
                <Check aria-hidden />
                Mark as checked
              </Button>
            ) : null}
            <Button variant="ghost" className="h-11 text-red-700 hover:text-red-800 dark:text-red-300" onClick={onDelete}>
              <Trash2 aria-hidden />
              Delete
            </Button>
          </div>
        </div>
      ) : null}
    </li>
  );
}

function Pill({ tone, children }: { tone: "red" | "amber"; children: string }) {
  return (
    <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-xs font-medium", tone === "red" ? "bg-red-100 text-red-900 dark:bg-red-900/40 dark:text-red-100" : "bg-amber-100 text-amber-900 dark:bg-amber-900/40 dark:text-amber-100")}>
      {children}
    </span>
  );
}

function SizeInput({ label, hint, optional, area, value, onChange }: { label: string; hint?: string; optional: boolean; area: boolean; value: number | null; onChange: (value: number | null) => void }) {
  const [text, setText] = useState(value == null ? "" : String(value));
  const parse = (t: string) => {
    const n = area ? parseQuantity(t) : parseLength(t);
    return n != null && n >= 0 && n <= 100_000 ? n : null;
  };
  const bad = text.trim() !== "" && parse(text) == null;
  return (
    <Field label={label} optional={optional} hint={bad ? <span className="text-red-700 dark:text-red-300">{area ? "Enter a number." : "Enter a size, such as 3.5 or 11'6\"."}</span> : hint}>
      {(id) => (
        <Input
          id={id}
          value={text}
          inputMode={area ? "decimal" : "text"}
          autoComplete="off"
          aria-invalid={bad}
          onChange={(e) => {
            setText(e.target.value);
            onChange(parse(e.target.value));
          }}
          onBlur={() => {
            const n = parse(text);
            if (n != null) setText(String(n));
          }}
          className="h-11 bg-background tabular-nums"
        />
      )}
    </Field>
  );
}

function CountInput({ label, value, onChange }: { label: string; value: number; onChange: (value: number) => void }) {
  const [text, setText] = useState(String(value));
  return (
    <Field label={label}>
      {(id) => (
        <Input
          id={id}
          type="number"
          inputMode="numeric"
          min={1}
          step={1}
          max={100000}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            const n = parseQuantity(e.target.value);
            onChange(n != null && Number.isInteger(n) && n > 0 && n <= 100_000 ? n : 0);
          }}
          className="h-11 bg-background tabular-nums"
        />
      )}
    </Field>
  );
}
