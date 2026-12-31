"use client";

import { useEffect, useState } from "react";
import { ArrowDownToLine, ArrowUpFromLine, ChevronRight, ClipboardCheck, Loader2, PackageOpen, Search, TriangleAlert, Undo2 } from "lucide-react";
import { getMaterials, setLowStock, type MaterialsView, type MaterialView } from "@/lib/actions/materials";
import { MATERIAL_STAGES } from "@/lib/materials/catalog";
import { formatQty, stockOf, stockState, unitLabel, usedOf, type EntryKind } from "@/lib/materials/stock";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { EntryDialog } from "@/components/projects/materials/entry-dialog";
import { EntryList } from "@/components/projects/materials/entry-list";
import { Field, FormError, parseQuantity } from "@/components/projects/materials/form-parts";
import { RequiredSection } from "@/components/projects/materials/required-section";
import { cn, formatDate } from "@/lib/utils";

const VIEWS = [
  { id: "stock", label: "Stock" },
  { id: "inward", label: "Inward" },
  { id: "outward", label: "Outward" },
  { id: "required", label: "Required" },
] as const;
type ViewId = (typeof VIEWS)[number]["id"];

const isLow = (m: MaterialView) => m.lowStock != null && stockOf(m.totals) <= m.lowStock;

/** Materials register: stock on site, inward, outward and required quantities. */
export function MaterialsPanel({ projectId }: { projectId: string }) {
  const [view, setView] = useState<MaterialsView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<ViewId>("stock");
  const [entry, setEntry] = useState<{ kind: EntryKind; material: MaterialView | null } | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let cancelled = false;
    getMaterials(projectId)
      .then((r) => {
        if (cancelled) return;
        if (r.ok) setView(r.data);
        else setError(r.error);
      })
      .catch(() => !cancelled && setError("Could not load materials. Check your connection and reload."));
    return () => {
      cancelled = true;
    };
  }, [projectId]);

  function saved(next: MaterialsView, text: string) {
    setView(next);
    setMessage(text);
    setVersion((v) => v + 1);
  }
  const record = (kind: EntryKind, material: MaterialView | null = null) => {
    setMessage(null);
    setOpenId(null);
    setEntry({ kind, material });
  };

  if (error) return <FormError message={error} />;
  if (!view) return <div className="h-64 animate-pulse rounded-2xl bg-slate-100 dark:bg-slate-800" aria-label="Loading materials" />;
  const open = view.materials.find((m) => m.id === openId) ?? null;

  return (
    <section aria-labelledby="materials-heading" className="space-y-5">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h3 id="materials-heading" className="font-display text-base font-semibold text-slate-900 dark:text-white">
            Materials
          </h3>
          <p className="text-sm text-slate-500 dark:text-slate-400">What came in, what went out and what is left on site.</p>
        </div>
        {view.canRecord ? (
          <div className="grid grid-cols-2 gap-2 sm:flex">
            <Button className="h-11 bg-lime-400 font-semibold text-slate-950 hover:bg-lime-300" onClick={() => record("inward")}>
              <ArrowDownToLine aria-hidden />
              Record inward
            </Button>
            <Button className="h-11 bg-slate-900 font-semibold text-white hover:bg-slate-800 dark:bg-white dark:text-slate-900 dark:hover:bg-slate-100" onClick={() => record("outward")}>
              <ArrowUpFromLine aria-hidden />
              Record outward
            </Button>
          </div>
        ) : null}
      </div>

      <div role="group" aria-label="Materials views" className="grid grid-cols-4 gap-1 rounded-xl bg-slate-100 p-1 sm:inline-grid dark:bg-slate-900">
        {VIEWS.map((v) => (
          <button
            key={v.id}
            type="button"
            aria-pressed={tab === v.id}
            onClick={() => {
              setTab(v.id);
              setMessage(null);
            }}
            className={cn(
              "min-h-11 rounded-lg px-2 text-sm font-medium text-slate-600 transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring sm:px-5 dark:text-slate-300",
              tab === v.id ? "bg-white text-slate-900 shadow-xs dark:bg-slate-700 dark:text-white" : "hover:text-slate-900 dark:hover:text-white"
            )}
          >
            {v.label}
          </button>
        ))}
      </div>

      <p role="status" className={cn("rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200", !message && "sr-only")}>
        {message}
      </p>

      {tab === "stock" ? <StockView view={view} onOpen={(m) => setOpenId(m.id)} onCount={() => record("count")} /> : null}
      {tab === "inward" ? (
        <EntryList key="inward" projectId={projectId} kinds="inward" version={version} canManage={view.canManage} emptyText="No inward entries yet." onChanged={saved} />
      ) : null}
      {tab === "outward" ? (
        <div className="space-y-4">
          {view.canRecord ? (
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" className="h-11" onClick={() => record("return")}>
                <Undo2 aria-hidden />
                Record return
              </Button>
              <Button variant="outline" className="h-11" onClick={() => record("damage")}>
                <TriangleAlert aria-hidden />
                Record damage
              </Button>
            </div>
          ) : null}
          <EntryList key="outward" projectId={projectId} kinds="outward,return,damage" version={version} canManage={view.canManage} emptyText="No outward entries yet." onChanged={saved} />
        </div>
      ) : null}
      {tab === "required" ? <RequiredSection projectId={projectId} view={view} onSaved={saved} /> : null}

      {open ? (
        <MaterialDialog key={open.id} projectId={projectId} view={view} material={open} version={version} onClose={() => setOpenId(null)} onRecord={record} onSaved={saved} />
      ) : null}
      {entry ? <EntryDialog projectId={projectId} view={view} kind={entry.kind} material={entry.material} onClose={() => setEntry(null)} onSaved={saved} /> : null}
    </section>
  );
}

function StockView({ view, onOpen, onCount }: { view: MaterialsView; onOpen: (m: MaterialView) => void; onCount: () => void }) {
  const [query, setQuery] = useState("");
  const [lowOnly, setLowOnly] = useState(false);
  const low = view.materials.filter(isLow);
  const q = query.trim().toLowerCase();
  const shown = (lowOnly && low.length ? low : view.materials).filter((m) => m.name.toLowerCase().includes(q));

  if (view.materials.length === 0) {
    return (
      <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-slate-300 px-4 py-10 text-center dark:border-slate-700">
        <PackageOpen className="h-8 w-8 text-slate-400" aria-hidden />
        <p className="font-semibold text-slate-900 dark:text-white">No materials recorded yet</p>
        <p className="max-w-md text-sm text-slate-500 dark:text-slate-400">
          {view.canRecord ? "Record the next delivery as an inward and it will show here." : "Stock shows here once the site team records the first delivery."}
          {view.canManage ? " If material is already on site, start with a stock count." : ""}
        </p>
        {view.canManage ? (
          <Button variant="outline" className="mt-2 h-11" onClick={onCount}>
            <ClipboardCheck aria-hidden />
            Record a stock count
          </Button>
        ) : null}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {low.length ? (
        <button
          type="button"
          aria-pressed={lowOnly}
          onClick={() => setLowOnly((v) => !v)}
          className="flex min-h-11 w-full items-center gap-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-2 text-left text-sm text-amber-900 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100"
        >
          <TriangleAlert className="h-4 w-4 shrink-0" aria-hidden />
          <span className="min-w-0 flex-1">
            <span className="font-semibold">{low.length} running low:</span> {low.slice(0, 3).map((m) => m.name).join(", ")}
            {low.length > 3 ? ` and ${low.length - 3} more` : ""}
          </span>
          <span className="shrink-0 font-medium underline underline-offset-4">{lowOnly ? "Show all" : "Show"}</span>
        </button>
      ) : null}
      <div className="flex gap-2">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden />
          <Input aria-label="Search materials" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search materials" className="h-11 pl-9" />
        </div>
        {view.canManage ? (
          <Button variant="outline" className="h-11" onClick={onCount}>
            <ClipboardCheck aria-hidden />
            Stock count
          </Button>
        ) : null}
      </div>
      {shown.length === 0 ? <p className="py-6 text-center text-sm text-slate-500 dark:text-slate-400">No material matches your search.</p> : null}
      {MATERIAL_STAGES.map((s) => {
        const own = shown.filter((m) => m.category === s.key);
        return own.length ? (
          <section key={s.key} aria-label={s.label} className="space-y-2">
            <h4 className="text-sm font-semibold text-slate-900 dark:text-white">{s.label}</h4>
            <ul className="divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200 bg-white dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-950">
              {own.map((m) => (
                <li key={m.id}>
                  <StockRow material={m} onOpen={() => onOpen(m)} />
                </li>
              ))}
            </ul>
          </section>
        ) : null;
      })}
    </div>
  );
}

function StockRow({ material: m, onOpen }: { material: MaterialView; onOpen: () => void }) {
  const stock = stockOf(m.totals);
  const low = isLow(m);
  return (
    <button type="button" onClick={onOpen} className="flex min-h-14 w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-slate-50 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring dark:hover:bg-slate-900">
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold text-slate-900 dark:text-white">{m.name}</span>
        <span className="block text-xs text-slate-500 dark:text-slate-400">
          {formatQty(m.totals.inward)} received · {formatQty(usedOf(m.totals))} {m.returnable ? "out with teams" : "used"}
          {m.lastEntry ? ` · ${formatDate(m.lastEntry)}` : ""}
        </span>
      </span>
      {low ? <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-900 dark:bg-amber-900/40 dark:text-amber-100">Low</span> : null}
      <span className={cn("shrink-0 text-right text-base font-semibold tabular-nums", stockState(stock, m.lowStock) === "out" && !low ? "text-slate-500 dark:text-slate-400" : "text-slate-900 dark:text-white")}>
        {formatQty(stock)} <span className="text-xs font-normal text-slate-500 dark:text-slate-400">{unitLabel(stock, m.unit)}</span>
      </span>
      <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" aria-hidden />
    </button>
  );
}

function MaterialDialog({ projectId, view, material: m, version, onClose, onRecord, onSaved }: {
  projectId: string;
  view: MaterialsView;
  material: MaterialView;
  version: number;
  onClose: () => void;
  onRecord: (kind: EntryKind, material: MaterialView) => void;
  onSaved: (view: MaterialsView, message: string) => void;
}) {
  const [level, setLevel] = useState(m.lowStock == null ? "" : String(m.lowStock));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [levelSaved, setLevelSaved] = useState(false);
  const stock = stockOf(m.totals);
  const used = usedOf(m.totals);

  async function saveLevel() {
    setBusy(true);
    setError(null);
    try {
      const r = await setLowStock({ projectId, materialId: m.id, lowStock: parseQuantity(level) });
      if (!r.ok) return setError(r.error);
      setLevelSaved(true);
      onSaved(r.data, `Low stock warning saved for ${m.name}.`);
    } catch {
      setError("Could not save. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[94dvh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{m.name}</DialogTitle>
          <DialogDescription>{formatQty(stock, m.unit)} in stock</DialogDescription>
        </DialogHeader>
        <div className="space-y-5">
          <dl className="grid grid-cols-3 gap-3 rounded-xl bg-slate-50 p-3 dark:bg-slate-900">
            {(
              [
                ["Received", m.totals.inward],
                [m.returnable ? "Out with teams" : "Used", used],
                ["Damaged", m.totals.damaged],
              ] as const
            ).map(([label, value]) => (
              <div key={label}>
                <dt className="text-xs text-slate-500 dark:text-slate-400">{label}</dt>
                <dd className="text-sm font-semibold tabular-nums text-slate-900 dark:text-white">{formatQty(value)}</dd>
              </div>
            ))}
          </dl>
          {view.canRecord ? (
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" className="h-11" onClick={() => onRecord("inward", m)}>
                Inward
              </Button>
              <Button variant="outline" className="h-11" disabled={stock <= 0} onClick={() => onRecord("outward", m)}>
                Outward
              </Button>
              <Button variant="outline" className="h-11" disabled={used <= 0} onClick={() => onRecord("return", m)}>
                Return
              </Button>
              <Button variant="outline" className="h-11" disabled={stock <= 0} onClick={() => onRecord("damage", m)}>
                Damage
              </Button>
              {view.canManage ? (
                <Button variant="outline" className="h-11" onClick={() => onRecord("count", m)}>
                  Stock count
                </Button>
              ) : null}
            </div>
          ) : null}
          {view.canRecord ? (
            <form
              className="space-y-2"
              onSubmit={(e) => {
                e.preventDefault();
                void saveLevel();
              }}
            >
              <Field label={`Warn when stock is at or below (${m.unit})`} hint="Leave empty for no warning.">
                {(id) => (
                  <div className="flex gap-2">
                    <Input
                      id={id}
                      type="number"
                      inputMode="decimal"
                      min={0}
                      step="0.001"
                      value={level}
                      onChange={(e) => {
                        setLevel(e.target.value);
                        setLevelSaved(false);
                      }}
                      className="h-11 max-w-40"
                    />
                    <Button type="submit" variant="outline" disabled={busy} className="h-11">
                      {busy ? <Loader2 className="animate-spin" aria-hidden /> : null}
                      {levelSaved ? "Saved" : "Save"}
                    </Button>
                  </div>
                )}
              </Field>
              <FormError message={error} />
            </form>
          ) : null}
          <div className="space-y-2">
            <h4 className="text-sm font-semibold text-slate-900 dark:text-white">History</h4>
            <EntryList projectId={projectId} kinds="" materialId={m.id} version={version} canManage={view.canManage} emptyText="No entries yet." onChanged={onSaved} />
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
