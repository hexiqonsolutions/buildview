"use server";

import { randomUUID } from "crypto";
import { createServiceRoleClient } from "@/lib/supabase/admin";
import { PublicError } from "@/lib/errors/public";
import { logServerError } from "@/lib/errors/server";
import { validate } from "@/lib/validations/parse";
import { projectIdSchema } from "@/lib/validations/data";
import {
  addDrawingSchema,
  calculationInputSchema,
  MAX_DRAWINGS,
  removeDrawingSchema,
  uploadDrawingSchema,
  versionedSchema,
  type AppliedRow,
  type StoredCalculation,
} from "@/lib/validations/material-calculation";
import { UPLOAD_RULES, verifyStoredUpload } from "@/lib/uploads/verify";
import { STORAGE_BUCKETS } from "@/lib/types";
import { calculate, convertQuantity, missingFields } from "@/lib/materials/calculator";
import { catalogMaterial } from "@/lib/materials/catalog";
import { access, assertFloors, audit, ensureMaterials, fail, loadFloors, refusal, type Result } from "@/lib/materials/server";
import { isReading, loadCalculation, loadVersion, storeCalculation, type CalculationRow } from "@/lib/materials/calculation-store";
import { getMaterials, type MaterialsView } from "@/lib/actions/materials";

/**
 * "Calculate from drawings". BuildView staff, Client Admin, Site Supervisor and
 * Site Engineer can use all of it, including saving the result to Required.
 * Reading the drawings runs in /api/materials/read-drawings (it can take minutes).
 */

export type CalculationView = Omit<StoredCalculation, "files" | "applied"> & {
  version: number;
  files: { id: string; name: string; size: number; readAt: string | null; url: string | null }[];
  /** False until the Claude API key is set on the server; sizes can still be typed in. */
  canRead: boolean;
  /** Drawings are being read right now. */
  reading: boolean;
};

const folder = (projectId: string) => `${projectId}/materials/drawings/`;
const bucket = () => createServiceRoleClient().storage.from(STORAGE_BUCKETS.PROJECT_MEDIA);

async function toView(row: Pick<CalculationRow, "version" | "data"> & { readingAt?: string | null }): Promise<CalculationView> {
  const { files, items, rates, settings, skip, notes } = row.data;
  const { data: signed } = files.length ? await bucket().createSignedUrls(files.map((f) => f.path), 3600) : { data: [] };
  const url = new Map((signed ?? []).filter((s) => !s.error && s.path).map((s) => [s.path as string, s.signedUrl]));
  return {
    version: row.version,
    files: files.map((f) => ({ id: f.id, name: f.name, size: f.size, readAt: f.readAt, url: url.get(f.path) ?? null })),
    items, rates, settings, skip, notes,
    canRead: Boolean(process.env.ANTHROPIC_API_KEY),
    reading: isReading({ readingAt: row.readingAt ?? null }),
  };
}

export async function getCalculation(projectId: string): Promise<Result<CalculationView>> {
  if (!validate(projectIdSchema, projectId).success) return { ok: false, error: "Invalid project." };
  try {
    await access(projectId, "record");
    const [row, floors] = await Promise.all([loadCalculation(projectId), loadFloors(projectId)]);
    // A floor deleted since then would block every later save. Rows left with no floor need a look.
    const known = new Set(floors.map((f) => f.id));
    row.data.items = row.data.items.map((i) => {
      const floorIds = i.floorIds.filter((id) => known.has(id));
      return floorIds.length === i.floorIds.length ? i : { ...i, floorIds, check: true };
    });
    return { ok: true, data: await toView(row) };
  } catch (err) {
    return fail("calc:get", err, "Could not open the calculation.");
  }
}

export async function saveCalculation(input: unknown): Promise<Result<CalculationView>> {
  const parsed = validate(calculationInputSchema, input);
  if (!parsed.success) return { ok: false, error: parsed.error };
  const { projectId, version, items, rates, settings, skip } = parsed.data;
  try {
    const { userId } = await access(projectId, "record");
    await assertFloors(projectId, items.flatMap((i) => i.floorIds));
    const row = await loadVersion(projectId, version);
    const data = { ...row.data, items, rates, settings, skip };
    return { ok: true, data: await toView({ version: await storeCalculation(projectId, version, userId, data), data }) };
  } catch (err) {
    return fail("calc:save", err, "Could not save the sizes.");
  }
}

export async function createDrawingUpload(input: unknown): Promise<Result<{ path: string; token: string }>> {
  const parsed = validate(uploadDrawingSchema, input);
  if (!parsed.success) return { ok: false, error: parsed.error };
  const { projectId, type } = parsed.data;
  try {
    await access(projectId, "record");
    const { data, error } = await bucket().createSignedUploadUrl(`${folder(projectId)}${randomUUID()}.${type === "application/pdf" ? "pdf" : "jpg"}`);
    if (error || !data) throw error ?? new Error("No upload URL");
    return { ok: true, data: { path: data.path, token: data.token } };
  } catch (err) {
    return fail("calc:upload", err, "Could not start the upload.");
  }
}

/** Adds an uploaded drawing to the calculation. */
export async function addDrawing(input: unknown): Promise<Result<CalculationView>> {
  const parsed = validate(addDrawingSchema, input);
  if (!parsed.success) return { ok: false, error: parsed.error };
  const { projectId, version, path, name } = parsed.data;
  try {
    const { userId } = await access(projectId, "record");
    if (!path.startsWith(folder(projectId)) || !/^[0-9a-f-]{36}\.(pdf|jpg)$/.test(path.slice(folder(projectId).length))) throw new PublicError("Invalid file.");
    const row = await loadVersion(projectId, version);
    if (row.data.files.some((f) => f.path === path)) return { ok: true, data: await toView(row) };
    if (row.data.files.length >= MAX_DRAWINGS) throw new PublicError(`Use at most ${MAX_DRAWINGS} drawings. Remove one first.`);
    const { size } = await verifyStoredUpload(UPLOAD_RULES.materialDrawing, path, "materials:drawing");
    const data = { ...row.data, files: [...row.data.files, { id: randomUUID(), name, path, size, readAt: null }] };
    return { ok: true, data: await toView({ version: await storeCalculation(projectId, version, userId, data), data }) };
  } catch (err) {
    return fail("calc:add", err, "Could not add the drawing.");
  }
}

/** Removes a drawing and the sizes read from it. */
export async function removeDrawing(input: unknown): Promise<Result<CalculationView>> {
  const parsed = validate(removeDrawingSchema, input);
  if (!parsed.success) return { ok: false, error: parsed.error };
  const { projectId, version, fileId } = parsed.data;
  try {
    const { userId } = await access(projectId, "record");
    const row = await loadVersion(projectId, version);
    const file = row.data.files.find((f) => f.id === fileId);
    if (!file) throw new PublicError("That drawing was already removed.");
    const files = row.data.files.filter((f) => f.id !== fileId);
    const data = { ...row.data, files, items: row.data.items.filter((i) => i.fileId !== fileId), notes: files.length ? row.data.notes : [] };
    const saved = await storeCalculation(projectId, version, userId, data);
    const { error } = await bucket().remove([file.path]);
    if (error) logServerError("materials:calc:removeFile", error);
    return { ok: true, data: await toView({ version: saved, data }) };
  } catch (err) {
    return fail("calc:remove", err, "Could not remove the drawing.");
  }
}

/** Saves the calculated quantities to Required, replacing what this calculation put there before. */
export async function applyCalculation(input: unknown): Promise<Result<{ materials: MaterialsView; version: number; saved: number }>> {
  const parsed = validate(versionedSchema, input);
  if (!parsed.success) return { ok: false, error: parsed.error };
  const { projectId, version } = parsed.data;
  try {
    const { userId } = await access(projectId, "record");
    const { data } = await loadVersion(projectId, version);
    if (data.items.some((i) => missingFields(i).length)) throw new PublicError("Some rows still need a size. Fill them in or delete them first.");
    if (data.items.some((i) => i.check)) throw new PublicError("Some sizes are not checked yet. Check them first.");
    const rows = calculate(data.items, data.rates, data.settings).filter((r) => !data.skip.includes(r.catalogKey));
    if (rows.length === 0) throw new PublicError("There is nothing to save yet. Add at least one size.");
    await assertFloors(projectId, rows.map((r) => r.floorId));

    // Use the unit the project already keeps each material in, where it can be converted.
    const admin = createServiceRoleClient();
    const { data: own, error: ownError } = await admin.from("project_materials" as never).select("name, unit").eq("project_id", projectId);
    if (ownError) throw ownError;
    const unitOf = new Map((own as unknown as { name: string; unit: string }[]).map((m) => [m.name.toLowerCase(), m.unit]));
    const ready = rows.map((r) => {
      const name = catalogMaterial(r.catalogKey)?.name ?? r.catalogKey;
      const unit = unitOf.get(name.toLowerCase()) ?? r.unit;
      const quantity = convertQuantity(r.quantity, r.unit, unit);
      if (quantity == null) throw new PublicError(`${name} is kept in ${unit} in this project, so ${r.unit} can't be converted. Untick it and add it by hand.`);
      return { ...r, unit, quantity };
    });
    const materials = await ensureMaterials(projectId, userId, ready.map((r) => ({ catalogKey: r.catalogKey, unit: r.unit as never })));
    const next: AppliedRow[] = ready.map((r, i) => ({ materialId: materials[i].id, stage: r.stage, floorId: r.floorId }));
    const keyOf = (r: AppliedRow) => `${r.materialId}|${r.stage}|${r.floorId ?? ""}`;
    const now = new Set(next.map(keyOf));
    const old = data.applied.filter((r) => !now.has(keyOf(r)));

    // Take the version first, and remember old and new rows until the save is done.
    let current = await storeCalculation(projectId, version, userId, { ...data, applied: [...old, ...next] });
    const { error } = await admin.rpc("save_material_plans" as never, {
      p_project: projectId,
      p_actor: userId,
      p_rows: [
        ...ready.map((r, i) => ({ material_id: materials[i].id, floor_id: r.floorId, stage: r.stage, quantity: r.quantity })),
        ...old.map((r) => ({ material_id: r.materialId, floor_id: r.floorId, stage: r.stage, quantity: 0 })),
      ],
    } as never);
    if (error) throw refusal(error, "");
    if (old.length) {
      try {
        current = await storeCalculation(projectId, current, userId, { ...data, applied: next });
      } catch (err) {
        logServerError("materials:calc:applied", err); // already saved; old rows are just removed again next time
      }
    }
    await audit("material_calculation_applied", projectId, null, { rows: ready.length, sizes: data.items.length });
    const view = await getMaterials(projectId);
    if (!view.ok) return view;
    return { ok: true, data: { materials: view.data, version: current, saved: ready.length } };
  } catch (err) {
    return fail("calc:apply", err, "Could not save the required quantities.");
  }
}
