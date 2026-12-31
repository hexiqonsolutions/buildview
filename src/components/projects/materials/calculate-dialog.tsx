"use client";

import { useEffect, useMemo, useState } from "react";
import { ChevronDown, ExternalLink, FileText, Loader2, ScanText, Trash2, Upload } from "lucide-react";
import type { MaterialsView } from "@/lib/actions/materials";
import { addDrawing, applyCalculation, createDrawingUpload, getCalculation, removeDrawing, saveCalculation, type CalculationView } from "@/lib/actions/material-calculation";
import { calculate, convertQuantity, DEFAULT_RATES, RATES, type CalcPart, type CalcRow, type CalcSettings, type Rates } from "@/lib/materials/calculator";
import { catalogMaterial, MATERIAL_STAGES, STAGE_LABELS } from "@/lib/materials/catalog";
import { formatQty, unitLabel } from "@/lib/materials/stock";
import { compressImage } from "@/lib/progression/photo-upload";
import { createClient } from "@/lib/supabase/client";
import { STORAGE_BUCKETS } from "@/lib/types";
import { MAX_DRAWINGS, MAX_READ_BYTES } from "@/lib/validations/material-calculation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FormError, parseQuantity } from "@/components/projects/materials/form-parts";
import { needsLook, SizeList } from "@/components/projects/materials/size-list";
import { cn } from "@/lib/utils";

const STEPS = [
  { id: "drawings", label: "1. Drawings" },
  { id: "sizes", label: "2. Sizes" },
  { id: "quantities", label: "3. Quantities" },
] as const;
type Step = (typeof STEPS)[number]["id"];

const primary = "h-11 bg-slate-900 text-white hover:bg-slate-800 dark:bg-white dark:text-slate-900 dark:hover:bg-slate-100";
const OFFLINE = "Could not connect. Check your internet and try again.";
const MB = 1024 * 1024;

/** Drawings → sizes → quantities. Nothing reaches Required until "Save to Required". */
export function CalculateDialog({ projectId, view, onClose, onSaved }: { projectId: string; view: MaterialsView; onClose: () => void; onSaved: (view: MaterialsView, message: string) => void }) {
  const [calc, setCalc] = useState<CalculationView | null>(null);
  const [dirty, setDirty] = useState(false);
  const [step, setStep] = useState<Step>("drawings");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [closeFailed, setCloseFailed] = useState(false);
  const [fileId, setFileId] = useState<string | null>(null);
  const reading = calc?.reading ?? false;

  useEffect(() => {
    let cancelled = false;
    getCalculation(projectId)
      .then((r) => {
        if (cancelled) return;
        if (!r.ok) return setError(r.error);
        setCalc(r.data);
        if (r.data.items.length && !r.data.reading) setStep("sizes");
      })
      .catch(() => !cancelled && setError(OFFLINE));
    return () => {
      cancelled = true;
    };
  }, [projectId]);

  // Someone else started a read, or the connection dropped during ours: wait for it here.
  const waiting = reading && !busy;
  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(() => {
      getCalculation(projectId)
        .then((r) => {
          if (r.ok && !r.data.reading) {
            setCalc(r.data);
            if (r.data.items.length) setStep("sizes");
          }
        })
        .catch(() => undefined); // tries again on the next tick
    }, 10_000);
    return () => clearInterval(timer);
  }, [waiting, projectId]);

  const edit = (change: Partial<Pick<CalculationView, "items" | "rates" | "settings" | "skip">>) => {
    setCalc((c) => (c ? { ...c, ...change } : c));
    setDirty(true);
    setCloseFailed(false);
  };

  /** Saves edits if there are any. Throws a message for the user when it can't. */
  async function flush(current: CalculationView, force = false): Promise<CalculationView> {
    if (!dirty && !force) return current;
    const { version, items, rates, settings, skip } = current;
    const r = await saveCalculation({ projectId, version, items, rates, settings, skip });
    if (!r.ok) throw new Refused(r.error);
    setCalc(r.data);
    setDirty(false);
    return r.data;
  }

  async function run(label: string, work: (current: CalculationView) => Promise<void>): Promise<boolean> {
    if (!calc || busy) return false;
    setBusy(label);
    setError(null);
    try {
      await work(calc);
      return true;
    } catch (err) {
      setError(err instanceof Refused ? err.message : OFFLINE);
      return false;
    } finally {
      setBusy(null);
    }
  }

  const go = (next: Step) => void run("Saving", async (c) => {
    await flush(c);
    setStep(next);
  });

  async function close() {
    if (busy && busy !== READING) return;
    if (!dirty || busy) return onClose();
    if (await run("Saving", async (c) => void (await flush(c)))) onClose();
    else setCloseFailed(true);
  }

  const upload = (files: File[]) => void run("Uploading", async (c) => {
    let current = await flush(c);
    for (const file of files) {
      if (current.files.length >= MAX_DRAWINGS) throw new Refused(`Use at most ${MAX_DRAWINGS} drawings. Remove one first.`);
      const { blob, type } = await prepare(file);
      const ticket = await createDrawingUpload({ projectId, type });
      if (!ticket.ok) throw new Refused(ticket.error);
      const { error: failed } = await createClient().storage.from(STORAGE_BUCKETS.PROJECT_MEDIA).uploadToSignedUrl(ticket.data.path, ticket.data.token, blob, { contentType: type });
      if (failed) throw new Refused(`${file.name} did not upload. Try again.`);
      const added = await addDrawing({ projectId, version: current.version, path: ticket.data.path, name: file.name });
      if (!added.ok) throw new Refused(added.error);
      current = added.data;
      setCalc(current);
    }
  });

  const remove = (id: string) => void run("Removing", async (c) => {
    const current = await flush(c);
    const r = await removeDrawing({ projectId, version: current.version, fileId: id });
    if (!r.ok) throw new Refused(r.error);
    setCalc(r.data);
  });

  const read = (fileIds: string[]) => void run(READING, async (c) => {
    const current = await flush(c);
    let answer: { ok: boolean; error?: string } | null = null;
    try {
      const res = await fetch("/api/materials/read-drawings", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ projectId, version: current.version, fileIds }) });
      answer = (await res.json()) as { ok: boolean; error?: string };
    } catch {
      // The read may still be running on the server; the fresh copy below says so.
    }
    const fresh = await getCalculation(projectId);
    if (!fresh.ok) throw new Refused(fresh.error);
    setCalc(fresh.data);
    if (answer?.ok) return setStep("sizes");
    if (!fresh.data.reading) throw new Refused(answer?.error ?? "Reading stopped before it finished. Try fewer drawings at a time, or type the sizes in.");
  });

  const apply = () => void run("Saving", async (c) => {
    const current = await flush(c, true);
    const r = await applyCalculation({ projectId, version: current.version });
    if (!r.ok) throw new Refused(r.error);
    onSaved(r.data.materials, `${r.data.saved} calculated ${r.data.saved === 1 ? "quantity" : "quantities"} saved to Required.`);
    onClose();
  });

  const shownFile = calc?.files.find((f) => f.id === fileId) ?? calc?.files[0] ?? null;

  return (
    <Dialog open onOpenChange={(open) => !open && void close()}>
      <DialogContent className={cn("flex max-h-[94dvh] flex-col gap-4 overflow-hidden p-4 sm:p-6", step === "sizes" && shownFile ? "sm:max-w-2xl lg:max-w-6xl" : "sm:max-w-2xl")}>
        <DialogHeader className="pr-8 text-left">
          <DialogTitle>Calculate from drawings</DialogTitle>
          <DialogDescription>Upload drawings, check the sizes, then save the quantities.</DialogDescription>
        </DialogHeader>

        <div role="group" aria-label="Steps" className="grid shrink-0 grid-cols-3 gap-1 rounded-xl bg-slate-100 p-1 dark:bg-slate-900">
          {STEPS.map((s) => (
            <button
              key={s.id}
              type="button"
              aria-current={step === s.id ? "step" : undefined}
              disabled={!calc || reading || busy != null}
              onClick={() => go(s.id)}
              className={cn(
                "min-h-11 rounded-lg px-1 text-sm font-medium text-slate-600 transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed dark:text-slate-300",
                step === s.id ? "bg-white text-slate-900 shadow-xs dark:bg-slate-700 dark:text-white" : "hover:text-slate-900 dark:hover:text-white"
              )}
            >
              {s.label}
            </button>
          ))}
        </div>

        <div className="-mx-1 min-h-0 flex-1 overflow-y-auto px-1 pb-1">
          {!calc ? (
            error ? null : <div className="h-48 animate-pulse rounded-2xl bg-slate-100 dark:bg-slate-800" aria-label="Loading the calculation" />
          ) : step === "drawings" ? (
            <Drawings calc={calc} busy={busy} onUpload={upload} onRemove={remove} onRead={read} />
          ) : step === "sizes" ? (
            <div className={cn(shownFile && "lg:grid lg:grid-cols-2 lg:gap-6")}>
              <div className="space-y-5">
                <Notes notes={calc.notes} />
                <SizeList items={calc.items} floors={view.floors} fileNames={new Map(calc.files.map((f) => [f.id, f.name]))} onChange={(items) => edit({ items })} onShowFile={setFileId} />
              </div>
              {shownFile ? <Viewer files={calc.files} file={shownFile} onPick={setFileId} /> : null}
            </div>
          ) : (
            <Quantities calc={calc} view={view} onEdit={edit} onFix={() => go("sizes")} />
          )}
        </div>

        <div className="shrink-0 space-y-3">
          <FormError message={error} />
          <div className="flex flex-col gap-2 sm:flex-row-reverse">
            {calc && !reading && step === "drawings" ? (
              <Button className={calc.canRead && calc.files.some((f) => !f.readAt) ? "h-11" : primary} variant={calc.canRead && calc.files.some((f) => !f.readAt) ? "outline" : "default"} disabled={busy != null} onClick={() => go("sizes")}>
                {calc.items.length ? "Next: check sizes" : "Type sizes by hand"}
              </Button>
            ) : null}
            {calc && step === "sizes" ? (
              <Button className={primary} disabled={busy != null || calc.items.length === 0} onClick={() => go("quantities")}>
                {busy ? <Loader2 className="animate-spin" aria-hidden /> : null}
                Next: quantities
              </Button>
            ) : null}
            {calc && step === "quantities" ? (
              <Button className={primary} disabled={busy != null || calc.items.length === 0 || calc.items.some(needsLook)} onClick={apply}>
                {busy ? <Loader2 className="animate-spin" aria-hidden /> : null}
                Save to Required
              </Button>
            ) : null}
            {closeFailed ? (
              <Button variant="outline" className="h-11" onClick={onClose}>
                Close without saving
              </Button>
            ) : null}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

const READING = "Reading";
/** A failure with a message written for the user. */
class Refused extends Error {}

async function prepare(file: File): Promise<{ blob: Blob; type: "application/pdf" | "image/jpeg" }> {
  if (file.type === "application/pdf" || /\.pdf$/i.test(file.name)) {
    if (file.size > MAX_READ_BYTES) throw new Refused(`${file.name} is over 20 MB. Split it or save it smaller.`);
    return { blob: file, type: "application/pdf" };
  }
  if (/\.(dwg|dxf)$/i.test(file.name)) throw new Refused(`${file.name} is a CAD file. Save it as PDF first.`);
  if (!file.type.startsWith("image/")) throw new Refused(`${file.name} can't be used. Upload a PDF or a photo.`);
  try {
    return { blob: (await compressImage(file, 3000)).blob, type: "image/jpeg" };
  } catch {
    throw new Refused(`${file.name} could not be opened. Save it as JPG or PDF first.`);
  }
}

function Drawings({ calc, busy, onUpload, onRemove, onRead }: { calc: CalculationView; busy: string | null; onUpload: (files: File[]) => void; onRemove: (id: string) => void; onRead: (ids: string[]) => void }) {
  const [asking, setAsking] = useState<string | null>(null);
  const unread = calc.files.filter((f) => !f.readAt);
  const tooBig = unread.reduce((n, f) => n + f.size, 0) > MAX_READ_BYTES;
  const reading = busy === READING || calc.reading;
  const locked = busy != null || calc.reading;
  const full = calc.files.length >= MAX_DRAWINGS;

  return (
    <div className="space-y-5">
      <label
        className={cn(
          "flex min-h-32 cursor-pointer flex-col items-center justify-center gap-1 rounded-2xl border border-dashed border-slate-300 px-4 py-6 text-center focus-within:ring-2 focus-within:ring-ring hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-900",
          (locked || full) && "pointer-events-none opacity-60"
        )}
      >
        {busy === "Uploading" ? <Loader2 className="h-6 w-6 animate-spin text-slate-500" aria-hidden /> : <Upload className="h-6 w-6 text-slate-500" aria-hidden />}
        <span className="font-semibold text-slate-900 dark:text-white">{busy === "Uploading" ? "Uploading…" : "Upload drawings"}</span>
        <span className="max-w-md text-sm text-slate-500 dark:text-slate-400">Floor plans, structural drawings, door and window schedule, bar schedule. PDF or photo, up to 20 MB each.</span>
        <input
          type="file"
          multiple
          accept=".pdf,application/pdf,image/*"
          className="sr-only"
          disabled={locked || full}
          onChange={(e) => {
            const files = [...(e.target.files ?? [])];
            e.target.value = "";
            if (files.length) onUpload(files);
          }}
        />
      </label>

      {calc.files.length ? (
        <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
          {calc.files.map((f) => {
            const sizes = calc.items.filter((i) => i.fileId === f.id).length;
            return (
              <li key={f.id} className="px-4 py-2">
                <div className="flex min-h-11 items-center gap-3">
                  <FileText className="h-5 w-5 shrink-0 text-slate-400" aria-hidden />
                  <span className="min-w-0 flex-1">
                    <span className="block break-words text-sm font-medium text-slate-900 dark:text-white">{f.name}</span>
                    <span className="block text-xs text-slate-500 dark:text-slate-400">
                      {f.size < MB / 10 ? "Under 0.1" : (f.size / MB).toFixed(1)} MB · {f.readAt ? `${sizes} ${sizes === 1 ? "size" : "sizes"} read` : "Not read yet"}
                    </span>
                  </span>
                  {f.readAt && calc.canRead ? (
                    <Button variant="ghost" className="h-11" disabled={locked} aria-label={`Read ${f.name} again`} onClick={() => setAsking(`read:${f.id}`)}>
                      Read again
                    </Button>
                  ) : null}
                  <Button variant="ghost" size="icon" className="h-11 w-11" disabled={locked} aria-label={`Remove ${f.name}`} onClick={() => (sizes ? setAsking(`remove:${f.id}`) : onRemove(f.id))}>
                    <Trash2 aria-hidden />
                  </Button>
                </div>
                {asking?.endsWith(f.id) ? (
                  <div role="alert" className="mb-2 space-y-2 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:bg-amber-950/40 dark:text-amber-100">
                    <p>
                      {asking.startsWith("read") ? `This replaces the ${sizes} sizes from this drawing, including your corrections.` : `This also removes the ${sizes} ${sizes === 1 ? "size" : "sizes"} read from this drawing.`}
                    </p>
                    <div className="flex gap-2">
                      <Button
                        variant="outline"
                        className="h-11 bg-background text-foreground"
                        onClick={() => {
                          setAsking(null);
                          if (asking.startsWith("read")) onRead([f.id]);
                          else onRemove(f.id);
                        }}
                      >
                        {asking.startsWith("read") ? "Read again" : "Remove"}
                      </Button>
                      <Button variant="ghost" className="h-11" onClick={() => setAsking(null)}>
                        Cancel
                      </Button>
                    </div>
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : null}

      <div role="status">
        {reading ? (
          <p className="flex items-start gap-2 rounded-xl bg-slate-100 px-4 py-3 text-sm text-slate-700 dark:bg-slate-900 dark:text-slate-200">
            <Loader2 className="mt-0.5 h-4 w-4 shrink-0 animate-spin" aria-hidden />
            Reading the sizes. This can take up to 5 minutes. You can close this and come back.
          </p>
        ) : null}
      </div>

      {!reading && unread.length && calc.canRead ? (
        <div className="space-y-2">
          <Button className={cn(primary, "w-full sm:w-auto")} disabled={locked || tooBig} onClick={() => onRead(unread.map((f) => f.id))}>
            <ScanText aria-hidden />
            Read sizes from {unread.length === 1 ? "this drawing" : `${unread.length} drawings`}
          </Button>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {tooBig ? "These drawings are over 20 MB together. Remove some, read the rest, then add them back." : "The drawings are sent to Claude, an AI service, which reads the sizes. Check them against the drawing before you save."}
          </p>
        </div>
      ) : null}
      {!calc.canRead ? (
        <p className="rounded-xl bg-slate-100 px-4 py-3 text-sm text-slate-700 dark:bg-slate-900 dark:text-slate-200">Automatic reading isn&apos;t switched on yet. You can type the sizes by hand and still get the quantities.</p>
      ) : null}
    </div>
  );
}

function Notes({ notes }: { notes: string[] }) {
  if (!notes.length) return null;
  return (
    <div className="rounded-xl bg-slate-100 px-4 py-3 text-sm text-slate-700 dark:bg-slate-900 dark:text-slate-200">
      <p className="font-semibold text-slate-900 dark:text-white">Missing or unclear on the drawings</p>
      <ul className="mt-1 list-disc space-y-0.5 pl-5">
        {notes.map((n) => (
          <li key={n}>{n}</li>
        ))}
      </ul>
    </div>
  );
}

function Viewer({ files, file, onPick }: { files: CalculationView["files"]; file: CalculationView["files"][number]; onPick: (id: string) => void }) {
  return (
    <aside aria-label="Drawing" className="mt-5 space-y-2 lg:sticky lg:top-0 lg:mt-0 lg:self-start">
      <div className="flex items-center gap-2">
        {files.length > 1 ? (
          <select aria-label="Drawing to show" value={file.id} onChange={(e) => onPick(e.target.value)} className="h-11 min-w-0 flex-1 rounded-md border border-input bg-background px-3 text-base md:text-sm">
            {files.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </select>
        ) : (
          <p className="min-w-0 flex-1 truncate text-sm font-medium text-slate-900 dark:text-white">{file.name}</p>
        )}
        {file.url ? (
          <Button asChild variant="outline" className="h-11">
            <a href={file.url} target="_blank" rel="noopener noreferrer">
              <ExternalLink aria-hidden />
              Open
            </a>
          </Button>
        ) : null}
      </div>
      {file.url ? (
        <div className="hidden h-[62dvh] overflow-auto rounded-xl border border-slate-200 bg-slate-100 lg:block dark:border-slate-700 dark:bg-slate-900">
          {/\.pdf(\?|$)/i.test(file.url) ? (
            <iframe src={file.url} title={file.name} className="h-full w-full" />
          ) : (
            // eslint-disable-next-line @next/next/no-img-element -- short-lived signed URL
            <img src={file.url} alt={file.name} className="w-full" />
          )}
        </div>
      ) : (
        <p className="text-sm text-slate-500 dark:text-slate-400">This drawing could not be opened.</p>
      )}
    </aside>
  );
}

const partText = (p: CalcPart, unit: string) =>
  `${p.work}: ${formatQty(Math.round(p.amount * 100) / 100, p.unit)}${p.rate === 1 ? "" : ` × ${p.rate} ${unitLabel(p.rate, unit)}`}${p.waste ? ` + ${p.waste}% wastage` : ""}`;

function Quantities({ calc, view, onEdit, onFix }: { calc: CalculationView; view: MaterialsView; onEdit: (change: Partial<Pick<CalculationView, "rates" | "settings" | "skip">>) => void; onFix: () => void }) {
  const { items, rates, settings, skip } = calc;
  const rows = useMemo(() => calculate(items, rates, settings), [items, rates, settings]);
  const look = items.filter(needsLook).length;
  const byMaterial = useMemo(() => {
    const map = new Map<string, CalcRow[]>();
    for (const r of rows) map.set(r.catalogKey, [...(map.get(r.catalogKey) ?? []), r]);
    return map;
  }, [rows]);
  const floorLabel = new Map(view.floors.map((f) => [f.id, f.label]));
  const setting = (change: Partial<CalcSettings>) => onEdit({ settings: { ...settings, ...change } });

  return (
    <div className="space-y-5">
      {look ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100">
          <p>
            {look} {look === 1 ? "size still needs" : "sizes still need"} a look before you can save.
          </p>
          <Button variant="outline" className="h-11 bg-background text-foreground" onClick={onFix}>
            Check sizes
          </Button>
        </div>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2">
        <Choice label="Concrete" value={settings.concrete} options={[["site", "Mixed on site"], ["rmc", "Ready-mix"]]} onChange={(v) => setting({ concrete: v as CalcSettings["concrete"] })} />
        <Choice label="Steel" value={settings.steel} options={[["estimate", "Estimate"], ["bars", "Bar schedule"]]} onChange={(v) => setting({ steel: v as CalcSettings["steel"] })} />
      </div>

      {MATERIAL_STAGES.map((s) => {
        const own = [...byMaterial].filter(([key]) => catalogMaterial(key)?.category === s.key);
        return own.length ? (
          <section key={s.key} aria-label={s.label} className="space-y-2">
            <h4 className="text-sm font-semibold text-slate-900 dark:text-white">{s.label}</h4>
            <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-950">
              {own.map(([key, lines]) => (
                <ResultRow
                  key={key}
                  catalogKey={key}
                  lines={lines}
                  view={view}
                  floorLabel={floorLabel}
                  included={!skip.includes(key)}
                  onInclude={(on) => onEdit({ skip: on ? skip.filter((k) => k !== key) : [...skip, key] })}
                />
              ))}
            </ul>
          </section>
        ) : null;
      })}
      {rows.length === 0 ? <p className="rounded-xl border border-dashed border-slate-300 px-4 py-8 text-center text-sm text-slate-500 dark:border-slate-700 dark:text-slate-400">Nothing to calculate yet. Add sizes first.</p> : null}

      <RatesEditor rates={rates} onChange={(next) => onEdit({ rates: next })} />
      <p className="text-sm text-slate-600 dark:text-slate-300">These are planning estimates. Have your engineer check them before ordering, especially the steel.</p>
    </div>
  );
}

function Choice({ label, value, options, onChange }: { label: string; value: string; options: [string, string][]; onChange: (value: string) => void }) {
  return (
    <fieldset className="space-y-1.5">
      <legend className="text-sm font-medium text-slate-900 dark:text-white">{label}</legend>
      <div className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1 dark:bg-slate-900">
        {options.map(([key, text]) => (
          <button
            key={key}
            type="button"
            aria-pressed={value === key}
            onClick={() => onChange(key)}
            className={cn(
              "min-h-11 rounded-lg px-2 text-sm font-medium text-slate-600 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring dark:text-slate-300",
              value === key && "bg-white text-slate-900 shadow-xs dark:bg-slate-700 dark:text-white"
            )}
          >
            {text}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

function ResultRow({ catalogKey, lines, view, floorLabel, included, onInclude }: { catalogKey: string; lines: CalcRow[]; view: MaterialsView; floorLabel: Map<string, string>; included: boolean; onInclude: (on: boolean) => void }) {
  const name = catalogMaterial(catalogKey)?.name ?? catalogKey;
  const own = view.materials.find((m) => m.name.toLowerCase() === name.toLowerCase());
  const base = lines[0].unit;
  // Shown in the unit the project already uses, which is also how it is saved.
  const unit = own && convertQuantity(1, base, own.unit) != null ? own.unit : base;
  const shown = lines.map((l) => ({ ...l, quantity: convertQuantity(l.quantity, base, unit) ?? l.quantity }));
  const total = shown.reduce((n, l) => n + l.quantity, 0);
  const clash = own != null && own.unit !== unit;
  const replaces = shown.filter((l) => own?.plans.some((p) => p.stage === l.stage && p.floorId === l.floorId && p.quantity !== l.quantity)).length;
  return (
    <li className="flex items-start">
      <label className="flex min-h-14 w-12 shrink-0 cursor-pointer items-center justify-center">
        <input type="checkbox" className="h-5 w-5 accent-slate-900 dark:accent-lime-400" checked={included} onChange={(e) => onInclude(e.target.checked)} aria-label={`Include ${name}`} />
      </label>
      <details className={cn("group min-w-0 flex-1", !included && "opacity-60")}>
        <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 py-2.5 pr-4 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold text-slate-900 dark:text-white">{name}</span>
            {clash ? <span className="block text-xs text-red-700 dark:text-red-300">This project keeps it in {own.unit}. Untick it and add it by hand.</span> : null}
            {!clash && replaces ? <span className="block text-xs text-slate-500 dark:text-slate-400">Replaces the quantity already in Required</span> : null}
          </span>
          <span className="shrink-0 text-base font-semibold tabular-nums text-slate-900 dark:text-white">{formatQty(Math.round(total * 1000) / 1000, unit)}</span>
          <ChevronDown className="h-4 w-4 shrink-0 text-slate-400 transition-transform group-open:rotate-180 motion-reduce:transition-none" aria-hidden />
        </summary>
        <ul className="space-y-2 pb-3 pr-4">
          {shown.map((l) => (
            <li key={`${l.stage}|${l.floorId ?? ""}`} className="rounded-lg bg-slate-50 px-3 py-2 text-sm dark:bg-slate-900">
              <p className="flex justify-between gap-3 text-slate-900 dark:text-white">
                <span>
                  {STAGE_LABELS[l.stage]} · {l.floorId ? (floorLabel.get(l.floorId) ?? "Removed floor") : "Whole project"}
                </span>
                <span className="shrink-0 tabular-nums">{formatQty(l.quantity, unit)}</span>
              </p>
              {l.parts.map((p) => (
                <p key={`${p.work}${p.rate}`} className="text-xs tabular-nums text-slate-500 dark:text-slate-400">
                  {partText(p, base)}
                </p>
              ))}
            </li>
          ))}
        </ul>
      </details>
    </li>
  );
}

function RatesEditor({ rates, onChange }: { rates: Rates; onChange: (rates: Rates) => void }) {
  const [reset, setReset] = useState(0);
  const changed = RATES.flatMap((g) => g.rates).filter((r) => rates[r.key] !== r.value).length;
  return (
    <details className="group rounded-xl border border-slate-200 dark:border-slate-800">
      <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 px-4 py-2 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
        <span className="flex-1">
          <span className="block text-sm font-semibold text-slate-900 dark:text-white">Rates and wastage</span>
          <span className="block text-xs text-slate-500 dark:text-slate-400">{changed ? `${changed} changed for this project` : "Standard Indian rates. You can change them for this project."}</span>
        </span>
        <ChevronDown className="h-4 w-4 shrink-0 text-slate-400 transition-transform group-open:rotate-180 motion-reduce:transition-none" aria-hidden />
      </summary>
      <div key={reset} className="space-y-5 border-t border-slate-100 px-4 py-4 dark:border-slate-800">
        {RATES.map((g) => (
          <fieldset key={g.label} className="space-y-3">
            <legend className="text-sm font-semibold text-slate-900 dark:text-white">{g.label}</legend>
            <div className="grid items-end gap-3 sm:grid-cols-2">
              {g.rates.map((r) => (
                <Field key={r.key} label={r.label}>
                  {(id) => (
                    <Input
                      id={id}
                      type="number"
                      inputMode="decimal"
                      min={0}
                      step="any"
                      defaultValue={rates[r.key]}
                      onChange={(e) => {
                        const n = parseQuantity(e.target.value);
                        if (n != null && n >= 0) onChange({ ...rates, [r.key]: n });
                      }}
                      onBlur={(e) => {
                        if (!((parseQuantity(e.target.value) ?? -1) >= 0)) e.target.value = String(rates[r.key]);
                      }}
                      className="h-11 tabular-nums"
                    />
                  )}
                </Field>
              ))}
            </div>
          </fieldset>
        ))}
        {changed ? (
          <Button
            variant="outline"
            className="h-11"
            onClick={() => {
              onChange(DEFAULT_RATES);
              setReset((n) => n + 1);
            }}
          >
            Use the standard rates
          </Button>
        ) : null}
      </div>
    </details>
  );
}
