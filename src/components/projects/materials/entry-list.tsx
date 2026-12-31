"use client";

import { useEffect, useState } from "react";
import { ImageIcon, Loader2 } from "lucide-react";
import { cancelMaterialEntry, listMaterialEntries, type MaterialEntryView, type MaterialsView } from "@/lib/actions/materials";
import { STAGE_LABELS } from "@/lib/materials/catalog";
import { formatQty, type EntryKind } from "@/lib/materials/stock";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field, FormError } from "@/components/projects/materials/form-parts";
import { cn, formatDate } from "@/lib/utils";

const KIND: Record<EntryKind, { label: string; tone: string }> = {
  inward: { label: "Inward", tone: "bg-emerald-100 text-emerald-900 dark:bg-emerald-900/40 dark:text-emerald-100" },
  outward: { label: "Outward", tone: "bg-sky-100 text-sky-900 dark:bg-sky-900/40 dark:text-sky-100" },
  return: { label: "Returned", tone: "bg-slate-100 text-slate-800 dark:bg-slate-800 dark:text-slate-100" },
  damage: { label: "Damaged", tone: "bg-red-100 text-red-900 dark:bg-red-900/40 dark:text-red-100" },
  count: { label: "Stock count", tone: "bg-amber-100 text-amber-900 dark:bg-amber-900/40 dark:text-amber-100" },
};

/** Entries newest first. `version` changes after a save, which reloads the list. */
export function EntryList({ projectId, kinds, materialId = null, version, canManage, emptyText, onChanged }: {
  projectId: string;
  /** Comma-separated kinds; empty = all. */
  kinds: string;
  materialId?: string | null;
  version: number;
  canManage: boolean;
  emptyText: string;
  onChanged: (view: MaterialsView, message: string) => void;
}) {
  const [entries, setEntries] = useState<MaterialEntryView[] | null>(null);
  const [more, setMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = (offset: number) => listMaterialEntries({ projectId, materialId, kinds: kinds ? kinds.split(",") : [], offset });

  useEffect(() => {
    let cancelled = false;
    listMaterialEntries({ projectId, materialId, kinds: kinds ? kinds.split(",") : [], offset: 0 })
      .then((r) => {
        if (cancelled) return;
        setError(r.ok ? null : r.error);
        if (r.ok) {
          setEntries(r.data.entries);
          setMore(r.data.more);
        }
      })
      .catch(() => !cancelled && setError("Could not load entries. Check your connection and reload."));
    return () => {
      cancelled = true;
    };
  }, [projectId, materialId, kinds, version]);

  async function loadMore() {
    setLoadingMore(true);
    try {
      const r = await load(entries?.length ?? 0);
      if (!r.ok) return setError(r.error);
      setEntries((prev) => {
        const seen = new Set(prev?.map((e) => e.id));
        return [...(prev ?? []), ...r.data.entries.filter((e) => !seen.has(e.id))];
      });
      setMore(r.data.more);
    } catch {
      setError("Could not load more entries. Check your connection.");
    } finally {
      setLoadingMore(false);
    }
  }

  if (error && !entries) return <FormError message={error} />;
  if (!entries) return <div className="h-32 animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800" aria-label="Loading entries" />;
  if (entries.length === 0) return <p className="rounded-xl border border-dashed border-slate-300 px-4 py-8 text-center text-sm text-slate-500 dark:border-slate-700 dark:text-slate-400">{emptyText}</p>;

  return (
    <div className="space-y-3">
      <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-950">
        {entries.map((e) => (
          <EntryRow key={e.id} entry={e} projectId={projectId} showName={!materialId} canManage={canManage} onChanged={onChanged} />
        ))}
      </ul>
      <FormError message={error} />
      {more ? (
        <Button variant="outline" className="h-11 w-full sm:w-auto" disabled={loadingMore} onClick={loadMore}>
          {loadingMore ? <Loader2 className="animate-spin" aria-hidden /> : null}
          Show older entries
        </Button>
      ) : null}
    </div>
  );
}

function EntryRow({ entry: e, projectId, showName, canManage, onChanged }: { entry: MaterialEntryView; projectId: string; showName: boolean; canManage: boolean; onChanged: (view: MaterialsView, message: string) => void }) {
  const [asking, setAsking] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const plus = e.kind === "inward" || e.kind === "return" || (e.kind === "count" && e.quantity > 0);
  const details = [
    e.stage ? STAGE_LABELS[e.stage] : null,
    e.floor,
    e.supplier,
    e.challanNo ? `Challan ${e.challanNo}` : null,
    e.vehicleNo,
    e.person ? `${e.kind === "outward" ? "Issued to" : e.kind === "return" ? "Returned by" : "Received by"} ${e.person}` : null,
  ].filter(Boolean);

  async function cancel() {
    setBusy(true);
    setError(null);
    try {
      const r = await cancelMaterialEntry({ projectId, entryId: e.id, reason });
      if (!r.ok) return setError(r.error);
      setAsking(false);
      onChanged(r.data, "Entry cancelled. It stays in the history.");
    } catch {
      setError("Could not cancel the entry. Check your connection.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <li className="space-y-2 px-4 py-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className={cn("rounded-full px-2 py-0.5 text-xs font-medium", e.cancelled ? "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300" : KIND[e.kind].tone)}>
              {e.cancelled ? `${KIND[e.kind].label} · cancelled` : KIND[e.kind].label}
            </span>
            {showName ? <span className={cn("text-sm font-semibold text-slate-900 dark:text-white", e.cancelled && "text-slate-500 line-through dark:text-slate-400")}>{e.materialName}</span> : null}
          </div>
          {details.length ? <p className="text-sm text-slate-600 dark:text-slate-300">{details.join(" · ")}</p> : null}
          {e.note ? <p className="whitespace-pre-line break-words text-sm text-slate-600 dark:text-slate-300">{e.note}</p> : null}
          {e.cancelled ? (
            <p className="text-sm text-slate-600 dark:text-slate-300">
              Cancelled{e.cancelled.by ? ` by ${e.cancelled.by}` : ""}: {e.cancelled.reason}
            </p>
          ) : null}
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {formatDate(e.date)}
            {e.recordedBy ? ` · Recorded by ${e.recordedBy}` : ""}
          </p>
        </div>
        <p className={cn("shrink-0 text-right text-base font-semibold tabular-nums text-slate-900 dark:text-white", e.cancelled && "text-slate-500 line-through dark:text-slate-400")}>
          {plus ? "+" : "−"}
          {formatQty(Math.abs(e.quantity), e.unit)}
        </p>
      </div>
      {e.photoUrl || (canManage && !e.cancelled && !asking) ? (
        <div className="-ml-3 flex flex-wrap">
          {e.photoUrl ? (
            <Button asChild variant="ghost" size="sm" className="h-11 sm:h-9">
              <a href={e.photoUrl} target="_blank" rel="noreferrer">
                <ImageIcon aria-hidden />
                View photo
              </a>
            </Button>
          ) : null}
          {canManage && !e.cancelled && !asking ? (
            <Button variant="ghost" size="sm" className="h-11 text-slate-600 sm:h-9 dark:text-slate-300" onClick={() => setAsking(true)}>
              Cancel entry
            </Button>
          ) : null}
        </div>
      ) : null}
      {asking ? (
        <form
          className="space-y-3 rounded-lg bg-slate-50 p-3 dark:bg-slate-900"
          onSubmit={(ev) => {
            ev.preventDefault();
            void cancel();
          }}
        >
          <Field label="Why is this entry wrong?">{(id) => <Input id={id} autoFocus required minLength={3} maxLength={300} value={reason} onChange={(ev) => setReason(ev.target.value)} className="h-11" />}</Field>
          <FormError message={error} />
          <div className="flex gap-2">
            <Button type="submit" variant="destructive" disabled={busy} className="h-11">
              {busy ? <Loader2 className="animate-spin" aria-hidden /> : null}
              Cancel this entry
            </Button>
            <Button type="button" variant="ghost" disabled={busy} className="h-11" onClick={() => setAsking(false)}>
              Keep it
            </Button>
          </div>
        </form>
      ) : null}
    </li>
  );
}
