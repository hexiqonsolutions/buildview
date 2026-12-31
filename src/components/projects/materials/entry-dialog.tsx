"use client";

import { useRef, useState, type FormEvent } from "react";
import { Camera, Loader2, X } from "lucide-react";
import { createClient as createBrowserClient } from "@/lib/supabase/client";
import { createMaterialPhotoUpload, saveMaterialEntry, type MaterialsView, type MaterialView } from "@/lib/actions/materials";
import type { SaveEntryInput } from "@/lib/validations/materials";
import { compressImage } from "@/lib/progression/photo-upload";
import { formatQty, stockOf, usedOf, type EntryKind } from "@/lib/materials/stock";
import { STORAGE_BUCKETS } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FloorSelect, FormError, parseQuantity, StageSelect } from "@/components/projects/materials/form-parts";
import { MaterialPicker, pickExisting, type PickedMaterial } from "@/components/projects/materials/material-picker";

const COPY: Record<EntryKind, { title: string; description: string; quantity: string; save: string }> = {
  inward: { title: "Record inward", description: "Material that arrived on site.", quantity: "Quantity received", save: "Save inward" },
  outward: { title: "Record outward", description: "Material issued from stock for work.", quantity: "Quantity issued", save: "Save outward" },
  return: { title: "Record a return", description: "Issued material that came back to stock.", quantity: "Quantity returned", save: "Save return" },
  damage: { title: "Record damage or loss", description: "Material in stock that can't be used any more.", quantity: "Quantity damaged or lost", save: "Save damage" },
  count: { title: "Record a stock count", description: "Enter what you counted on site. The register is corrected to match.", quantity: "Quantity counted", save: "Save count" },
};

export function EntryDialog({ projectId, view, kind, material, onClose, onSaved }: {
  projectId: string;
  view: MaterialsView;
  kind: EntryKind;
  material: MaterialView | null;
  onClose: () => void;
  onSaved: (view: MaterialsView, message: string) => void;
}) {
  const [picked, setPicked] = useState<PickedMaterial | null>(material ? pickExisting(material) : null);
  const [quantity, setQuantity] = useState("");
  const [date, setDate] = useState(view.today);
  const [stage, setStage] = useState<string>(material?.category ?? "structure");
  const [floorId, setFloorId] = useState("");
  const [supplier, setSupplier] = useState("");
  const [vehicleNo, setVehicleNo] = useState("");
  const [challanNo, setChallanNo] = useState("");
  const [person, setPerson] = useState("");
  const [note, setNote] = useState("");
  const [photo, setPhoto] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedNote, setSavedNote] = useState<string | null>(null);
  const clientKey = useRef(crypto.randomUUID());
  const uploaded = useRef<{ file: File; path: string } | null>(null);

  const copy = COPY[kind];
  const hasPlace = kind === "outward" || kind === "return";
  const hasPhoto = kind === "inward" || kind === "damage";
  const only =
    kind === "outward" || kind === "damage"
      ? view.materials.filter((m) => stockOf(m.totals) > 0)
      : kind === "return"
        ? view.materials.filter((m) => usedOf(m.totals) > 0)
        : undefined;

  const qty = parseQuantity(quantity);
  const inStock = picked?.existing ? stockOf(picked.existing.totals) : 0;
  const hint =
    !picked || qty == null
      ? null
      : kind === "inward"
        ? `Stock will be ${formatQty(inStock + qty, picked.unit)}.`
        : kind === "outward" || kind === "damage"
          ? qty > inStock
            ? `Only ${formatQty(inStock, picked.unit)} in stock.`
            : `${formatQty(inStock - qty, picked.unit)} will be left.`
          : kind === "count" && qty !== inStock
            ? `The register says ${formatQty(inStock, picked.unit)}: ${formatQty(Math.abs(qty - inStock), picked.unit)} ${qty < inStock ? "missing" : "extra"}.`
            : null;

  async function uploadPhoto(file: File): Promise<string> {
    if (uploaded.current?.file === file) return uploaded.current.path; // already sent on an earlier try
    const { blob } = await compressImage(file);
    const ticket = await createMaterialPhotoUpload(projectId);
    if (!ticket.ok) throw new Error(ticket.error);
    const { error: uploadError } = await createBrowserClient()
      .storage.from(STORAGE_BUCKETS.PROJECT_MEDIA)
      .uploadToSignedUrl(ticket.data.path, ticket.data.token, blob, { contentType: "image/jpeg" });
    if (uploadError) throw new Error("The photo could not be uploaded. Try again, or remove it and save without it.");
    uploaded.current = { file, path: ticket.data.path };
    return ticket.data.path;
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const another = (event.nativeEvent as SubmitEvent).submitter?.getAttribute("value") === "another";
    setError(null);
    setSavedNote(null);
    if (!picked) return setError("Choose a material.");
    if (qty == null) return setError("Enter the quantity.");
    setBusy(true);
    try {
      const photoPath = hasPhoto && photo ? await uploadPhoto(photo) : null;
      const base = { projectId, clientKey: clientKey.current, date, quantity: qty };
      const materialId = picked.existing?.id ?? "";
      const place = { floorId: floorId || null, stage: stage as never };
      const input: SaveEntryInput =
        kind === "inward"
          ? { ...base, kind, material: picked.ref, supplier, vehicleNo, challanNo, person, note, photoPath }
          : kind === "outward"
            ? { ...base, ...place, kind, materialId, person, note }
            : kind === "return"
              ? { ...base, ...place, kind, materialId, person, note }
              : kind === "damage"
                ? { ...base, kind, materialId, note, photoPath }
                : { ...base, kind, material: picked.ref, note };
      const result = await saveMaterialEntry(input);
      if (!result.ok) return setError(result.error);
      const message = `Saved: ${picked.name}, ${formatQty(qty, picked.unit)}.`;
      onSaved(result.data, message);
      if (!another) return onClose();
      // Same truck or same team: keep the shared details, clear the rest.
      clientKey.current = crypto.randomUUID();
      setPicked(null);
      setQuantity("");
      setNote("");
      setPhoto(null);
      setSavedNote(message);
    } catch (err) {
      setError(err instanceof Error && /photo/i.test(err.message) ? err.message : "Could not reach BuildView. Check your connection and save again; it won't be saved twice.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent className="max-h-[94dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{copy.title}</DialogTitle>
          <DialogDescription>{copy.description}</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          {savedNote ? (
            <p role="status" className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200">
              {savedNote} Add the next one.
            </p>
          ) : null}
          <MaterialPicker
            materials={view.materials}
            only={only}
            emptyText={kind === "return" ? "Nothing is out to return." : "Nothing in stock yet. Record an inward first."}
            value={picked}
            onChange={(next) => {
              setPicked(next);
              if (next) setStage(next.category);
            }}
          />
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={picked ? `${copy.quantity} (${picked.unit})` : copy.quantity} hint={hint}>
              {(id) => <Input id={id} type="number" inputMode="decimal" step="0.001" min={kind === "count" ? 0 : 0.001} required value={quantity} onChange={(e) => setQuantity(e.target.value)} className="h-11" />}
            </Field>
            <Field label="Date">
              {(id) => <Input id={id} type="date" required max={view.today} value={date} onChange={(e) => setDate(e.target.value)} className="h-11" />}
            </Field>
            {hasPlace ? (
              <>
                <Field label="Stage">{(id) => <StageSelect id={id} value={stage} onChange={setStage} />}</Field>
                <Field label="Floor">
                  {(id) => <FloorSelect id={id} value={floorId} floors={view.floors} emptyLabel="No single floor" onChange={setFloorId} />}
                </Field>
              </>
            ) : null}
            {kind === "inward" ? (
              <>
                <Field label="Supplier" optional>
                  {(id) => (
                    <>
                      <Input id={id} value={supplier} maxLength={120} list={`${id}-list`} autoComplete="off" onChange={(e) => setSupplier(e.target.value)} className="h-11" />
                      <datalist id={`${id}-list`}>
                        {view.suppliers.map((s) => (
                          <option key={s} value={s} />
                        ))}
                      </datalist>
                    </>
                  )}
                </Field>
                <Field label="Challan number" optional>
                  {(id) => <Input id={id} value={challanNo} maxLength={60} autoComplete="off" onChange={(e) => setChallanNo(e.target.value)} className="h-11" />}
                </Field>
                <Field label="Vehicle number" optional>
                  {(id) => <Input id={id} value={vehicleNo} maxLength={20} autoComplete="off" autoCapitalize="characters" onChange={(e) => setVehicleNo(e.target.value)} className="h-11 uppercase" />}
                </Field>
              </>
            ) : null}
            {kind === "inward" || hasPlace ? (
              <Field label={kind === "inward" ? "Received by" : kind === "outward" ? "Issued to" : "Returned by"} optional={kind !== "outward"}>
                {(id) => <Input id={id} value={person} required={kind === "outward"} maxLength={120} autoComplete="off" onChange={(e) => setPerson(e.target.value)} placeholder={kind === "outward" ? "Person or contractor" : undefined} className="h-11" />}
              </Field>
            ) : null}
          </div>
          {hasPhoto ? <PhotoInput label={kind === "inward" ? "Challan photo" : "Photo"} file={photo} onChange={setPhoto} /> : null}
          <Field label={kind === "damage" ? "What happened" : "Note"} optional={kind !== "damage"}>
            {(id) => <Textarea id={id} rows={2} value={note} required={kind === "damage"} maxLength={500} onChange={(e) => setNote(e.target.value)} />}
          </Field>
          <FormError message={error} />
          <div className="flex flex-col gap-2 sm:flex-row-reverse">
            <Button type="submit" disabled={busy} className="h-11 bg-slate-900 text-white hover:bg-slate-800 dark:bg-white dark:text-slate-900 dark:hover:bg-slate-100">
              {busy ? <Loader2 className="animate-spin" aria-hidden /> : null}
              {copy.save}
            </Button>
            {kind === "inward" || kind === "outward" ? (
              <Button type="submit" value="another" variant="outline" disabled={busy} className="h-11">
                Save and add another
              </Button>
            ) : null}
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function PhotoInput({ label, file, onChange }: { label: string; file: File | null; onChange: (file: File | null) => void }) {
  return (
    <Field label={label} optional>
      {(id) =>
        file ? (
          <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 pl-3 dark:border-slate-700">
            <span className="truncate text-sm text-slate-700 dark:text-slate-300">{file.name}</span>
            <Button type="button" variant="ghost" size="icon" className="h-11 w-11 shrink-0" aria-label="Remove photo" onClick={() => onChange(null)}>
              <X />
            </Button>
          </div>
        ) : (
          <label htmlFor={id} className="flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed border-slate-300 text-sm font-medium text-slate-700 focus-within:ring-2 focus-within:ring-ring hover:bg-slate-50 dark:border-slate-600 dark:text-slate-300 dark:hover:bg-slate-900">
            <Camera className="h-4 w-4" aria-hidden />
            Take or choose a photo
            <input id={id} type="file" accept="image/*" className="sr-only" onChange={(e) => onChange(e.target.files?.[0] ?? null)} />
          </label>
        )
      }
    </Field>
  );
}
