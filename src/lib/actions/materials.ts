"use server";

import { randomUUID } from "crypto";
import { createServiceRoleClient } from "@/lib/supabase/admin";
import { fetchAllRows } from "@/lib/supabase/fetch-all";
import { PublicError } from "@/lib/errors/public";
import { validate } from "@/lib/validations/parse";
import { projectIdSchema } from "@/lib/validations/data";
import {
  cancelEntrySchema,
  listEntriesSchema,
  lowStockSchema,
  savePlansSchema,
  saveEntrySchema,
} from "@/lib/validations/materials";
import { todayInIndia } from "@/lib/progression/checklist-completion";
import type { MaterialStage } from "@/lib/materials/catalog";
import { NO_TOTALS, type EntryKind, type MaterialTotals, type PlanRow, type UsageRow } from "@/lib/materials/stock";
import { UPLOAD_RULES, verifyStoredUpload } from "@/lib/uploads/verify";
import { STORAGE_BUCKETS } from "@/lib/types";
import {
  access, assertFloors, audit, ensureMaterials, fail, findMaterial, loadFloors, refusal,
  type MaterialFloor, type MaterialRow, type Result,
} from "@/lib/materials/server";

/**
 * Materials register (migration 068). Everyone on a Construction Intelligence
 * project can view it. Site Engineer, Site Supervisor, Client Admin and
 * BuildView staff record entries; Client Admin and staff also cancel entries,
 * record stock counts and set required quantities.
 */

export type MaterialView = {
  id: string;
  catalogKey: string | null;
  name: string;
  category: MaterialStage;
  unit: string;
  returnable: boolean;
  lowStock: number | null;
  totals: MaterialTotals;
  lastEntry: string | null;
  plans: PlanRow[];
  usage: UsageRow[];
};
export type MaterialsView = {
  canRecord: boolean;
  canManage: boolean;
  /** Calculate from drawings (once migration 069 is applied). */
  canCalculate: boolean;
  today: string;
  materials: MaterialView[];
  floors: MaterialFloor[];
  suppliers: string[];
};
export type MaterialEntryView = {
  id: string;
  kind: EntryKind;
  materialId: string;
  materialName: string;
  unit: string;
  quantity: number;
  date: string;
  floor: string | null;
  stage: MaterialStage | null;
  supplier: string | null;
  vehicleNo: string | null;
  challanNo: string | null;
  person: string | null;
  note: string | null;
  photoUrl: string | null;
  recordedBy: string | null;
  recordedAt: string;
  cancelled: { at: string; by: string | null; reason: string } | null;
};

const ENTRY_PAGE = 50;

// ------------------------------------------------------------------ read

export async function getMaterials(projectId: string): Promise<Result<MaterialsView>> {
  if (!validate(projectIdSchema, projectId).success) return { ok: false, error: "Invalid project." };
  try {
    const { canRecord, canManage } = await access(projectId, "view");
    const admin = createServiceRoleClient();
    const [materials, totals, usage, plans, floors, suppliers, calculations] = await Promise.all([
      fetchAllRows<MaterialRow>((from, to) =>
        admin.from("project_materials" as never).select("*").eq("project_id", projectId).order("name").order("id").range(from, to)
      ),
      fetchAllRows<{ material_id: string; last_entry: string | null } & Record<keyof MaterialTotals, number>>((from, to) =>
        admin.rpc("material_totals" as never, { p_project: projectId } as never).order("material_id" as never).range(from, to)
      ),
      fetchAllRows<{ material_id: string; stage: string | null; floor_id: string | null; used: number }>((from, to) =>
        admin
          .rpc("material_usage" as never, { p_project: projectId } as never)
          .order("material_id" as never)
          .order("stage" as never)
          .order("floor_id" as never)
          .range(from, to)
      ),
      fetchAllRows<{ material_id: string; stage: MaterialStage; floor_id: string | null; quantity: number }>((from, to) =>
        admin.from("material_plans" as never).select("material_id, stage, floor_id, quantity").eq("project_id", projectId).order("id").range(from, to)
      ),
      loadFloors(projectId),
      admin
        .from("material_entries" as never)
        .select("supplier")
        .eq("project_id", projectId)
        .not("supplier", "is", null)
        .order("created_at", { ascending: false })
        .limit(300),
      canRecord ? admin.from("material_calculations" as never).select("project_id").limit(1) : Promise.resolve({ error: true }),
    ]);
    const error = materials.error ?? totals.error ?? usage.error ?? plans.error ?? suppliers.error;
    if (error) throw error;

    const totalOf = new Map(totals.data.map((t) => [t.material_id, t]));
    const view = materials.data.map((m): MaterialView => {
      const t = totalOf.get(m.id);
      return {
        id: m.id,
        catalogKey: m.catalog_key,
        name: m.name,
        category: m.category,
        unit: m.unit,
        returnable: m.returnable,
        lowStock: m.low_stock == null ? null : Number(m.low_stock),
        totals: t
          ? { inward: Number(t.inward), outward: Number(t.outward), returned: Number(t.returned), damaged: Number(t.damaged), counted: Number(t.counted) }
          : NO_TOTALS,
        lastEntry: t?.last_entry ?? null,
        plans: plans.data.filter((p) => p.material_id === m.id).map((p) => ({ stage: p.stage, floorId: p.floor_id, quantity: Number(p.quantity) })),
        usage: usage.data.filter((u) => u.material_id === m.id).map((u) => ({ stage: u.stage, floorId: u.floor_id, used: Number(u.used) })),
      };
    });
    const names = ((suppliers.data ?? []) as unknown as { supplier: string }[]).map((s) => s.supplier);
    return {
      ok: true,
      data: { canRecord, canManage, canCalculate: !calculations.error, today: todayInIndia(), materials: view, floors, suppliers: [...new Set(names)].slice(0, 50) },
    };
  } catch (err) {
    return fail("get", err, "Could not load materials.");
  }
}

export async function listMaterialEntries(input: unknown): Promise<Result<{ entries: MaterialEntryView[]; more: boolean }>> {
  const parsed = validate(listEntriesSchema, input);
  if (!parsed.success) return { ok: false, error: parsed.error };
  const { projectId, materialId, kinds, offset } = parsed.data;
  try {
    await access(projectId, "view");
    const admin = createServiceRoleClient();
    let query = admin.from("material_entries" as never).select("*").eq("project_id", projectId);
    if (materialId) query = query.eq("material_id", materialId);
    if (kinds.length) query = query.in("kind", kinds);
    const { data, error } = await query
      .order("entry_date", { ascending: false })
      .order("created_at", { ascending: false })
      .order("id")
      .range(offset, offset + ENTRY_PAGE); // one extra row tells us if there are more
    if (error) throw error;
    const all = (data ?? []) as unknown as Array<{
      id: string; kind: EntryKind; material_id: string; quantity: number; entry_date: string; floor_id: string | null; stage: MaterialStage | null;
      supplier: string | null; vehicle_no: string | null; challan_no: string | null; person: string | null; note: string | null; photo_path: string | null;
      created_by: string | null; created_at: string; cancelled_at: string | null; cancelled_by: string | null; cancel_reason: string | null;
    }>;
    const rows = all.slice(0, ENTRY_PAGE);
    if (rows.length === 0) return { ok: true, data: { entries: [], more: false } };

    const materialIds = [...new Set(rows.map((r) => r.material_id))];
    const userIds = [...new Set(rows.flatMap((r) => [r.created_by, r.cancelled_by]).filter(Boolean))] as string[];
    const paths = rows.map((r) => r.photo_path).filter((p): p is string => Boolean(p));
    const [materials, users, floors, signed] = await Promise.all([
      admin.from("project_materials" as never).select("id, name, unit").in("id", materialIds),
      userIds.length ? admin.from("users").select("id, full_name").in("id", userIds) : Promise.resolve({ data: [] }),
      loadFloors(projectId),
      paths.length ? admin.storage.from(STORAGE_BUCKETS.PROJECT_MEDIA).createSignedUrls(paths, 3600) : Promise.resolve({ data: [] }),
    ]);
    const material = new Map(((materials.data ?? []) as unknown as { id: string; name: string; unit: string }[]).map((m) => [m.id, m]));
    const user = new Map(((users.data ?? []) as { id: string; full_name: string | null }[]).map((u) => [u.id, u.full_name]));
    const floor = new Map(floors.map((f) => [f.id, f.label]));
    const photo = new Map((signed.data ?? []).filter((s) => !s.error && s.path).map((s) => [s.path as string, s.signedUrl]));
    return {
      ok: true,
      data: {
        more: all.length > ENTRY_PAGE,
        entries: rows.map((r) => ({
          id: r.id,
          kind: r.kind,
          materialId: r.material_id,
          materialName: material.get(r.material_id)?.name ?? "Material",
          unit: material.get(r.material_id)?.unit ?? "",
          quantity: Number(r.quantity),
          date: r.entry_date,
          floor: r.floor_id ? (floor.get(r.floor_id) ?? "Removed floor") : null,
          stage: r.stage,
          supplier: r.supplier,
          vehicleNo: r.vehicle_no,
          challanNo: r.challan_no,
          person: r.person,
          note: r.note,
          photoUrl: r.photo_path ? (photo.get(r.photo_path) ?? null) : null,
          recordedBy: r.created_by ? (user.get(r.created_by) ?? null) : null,
          recordedAt: r.created_at,
          cancelled: r.cancelled_at
            ? { at: r.cancelled_at, by: r.cancelled_by ? (user.get(r.cancelled_by) ?? null) : null, reason: r.cancel_reason ?? "" }
            : null,
        })),
      },
    };
  } catch (err) {
    return fail("list", err, "Could not load entries.");
  }
}

// ------------------------------------------------------------------ write

/** Upload link for a challan or damage photo (JPEG, shrunk in the browser). */
export async function createMaterialPhotoUpload(projectId: string): Promise<Result<{ path: string; token: string }>> {
  if (!validate(projectIdSchema, projectId).success) return { ok: false, error: "Invalid project." };
  try {
    await access(projectId, "record");
    const { data, error } = await createServiceRoleClient()
      .storage.from(STORAGE_BUCKETS.PROJECT_MEDIA)
      .createSignedUploadUrl(`${projectId}/materials/${randomUUID()}.jpg`);
    if (error || !data) throw error ?? new Error("No upload URL");
    return { ok: true, data: { path: data.path, token: data.token } };
  } catch (err) {
    return fail("photo", err, "Could not start the photo upload.");
  }
}

export async function saveMaterialEntry(input: unknown): Promise<Result<MaterialsView>> {
  const parsed = validate(saveEntrySchema, input);
  if (!parsed.success) return { ok: false, error: parsed.error };
  const d = parsed.data;
  try {
    const { userId } = await access(d.projectId, d.kind === "count" ? "manage" : "record");
    if (d.date > todayInIndia()) throw new PublicError("The date can't be in the future.");
    if ("floorId" in d) await assertFloors(d.projectId, [d.floorId]);
    const photoPath = "photoPath" in d ? d.photoPath : null;
    if (photoPath) {
      if (!photoPath.startsWith(`${d.projectId}/materials/`)) throw new PublicError("Invalid photo.");
      await verifyStoredUpload(UPLOAD_RULES.projectPhoto, photoPath, "materials:photo");
    }
    const material = "material" in d ? (await ensureMaterials(d.projectId, userId, [d.material]))[0] : await findMaterial(d.projectId, d.materialId);

    const { data: entryId, error } = await createServiceRoleClient().rpc("record_material_entry" as never, {
      p: {
        project_id: d.projectId,
        material_id: material.id,
        kind: d.kind,
        quantity: d.quantity,
        entry_date: d.date,
        floor_id: "floorId" in d ? d.floorId : null,
        stage: "stage" in d ? d.stage : null,
        supplier: "supplier" in d ? d.supplier : null,
        vehicle_no: "vehicleNo" in d ? (d.vehicleNo?.toUpperCase() ?? null) : null,
        challan_no: "challanNo" in d ? d.challanNo : null,
        person: "person" in d ? d.person : null,
        note: d.note,
        photo_path: photoPath,
        client_key: d.clientKey,
        created_by: userId,
      },
    } as never);
    if (error) throw refusal(error, material.unit);
    if (d.kind === "count") {
      await audit("material_stock_counted", d.projectId, entryId as unknown as string, { material: material.name, counted: d.quantity });
    }
    return getMaterials(d.projectId);
  } catch (err) {
    return fail("save", err, "Could not save the entry.");
  }
}

export async function cancelMaterialEntry(input: unknown): Promise<Result<MaterialsView>> {
  const parsed = validate(cancelEntrySchema, input);
  if (!parsed.success) return { ok: false, error: parsed.error };
  const { projectId, entryId, reason } = parsed.data;
  try {
    const { userId } = await access(projectId, "manage");
    const { error } = await createServiceRoleClient().rpc("cancel_material_entry" as never, {
      p_project: projectId, p_entry: entryId, p_actor: userId, p_reason: reason,
    } as never);
    if (error) throw refusal(error, "");
    await audit("material_entry_cancelled", projectId, entryId, { reason });
    return getMaterials(projectId);
  } catch (err) {
    return fail("cancel", err, "Could not cancel the entry.");
  }
}

export async function setLowStock(input: unknown): Promise<Result<MaterialsView>> {
  const parsed = validate(lowStockSchema, input);
  if (!parsed.success) return { ok: false, error: parsed.error };
  const { projectId, materialId, lowStock } = parsed.data;
  try {
    await access(projectId, "record");
    await findMaterial(projectId, materialId);
    const { error } = await createServiceRoleClient()
      .from("project_materials" as never)
      .update({ low_stock: lowStock } as never)
      .eq("id", materialId)
      .eq("project_id", projectId);
    if (error) throw error;
    return getMaterials(projectId);
  } catch (err) {
    return fail("lowStock", err, "Could not save the warning level.");
  }
}

/** Set required quantities (typed or imported). Quantity 0 removes one. */
export async function saveMaterialPlans(input: unknown): Promise<Result<MaterialsView>> {
  const parsed = validate(savePlansSchema, input);
  if (!parsed.success) return { ok: false, error: parsed.error };
  const { projectId, rows } = parsed.data;
  try {
    const { userId } = await access(projectId, "manage");
    await assertFloors(projectId, rows.map((r) => r.floorId));
    const materials = await ensureMaterials(projectId, userId, rows.map((r) => r.material));
    const { error } = await createServiceRoleClient().rpc("save_material_plans" as never, {
      p_project: projectId,
      p_actor: userId,
      p_rows: rows.map((r, i) => ({ material_id: materials[i].id, floor_id: r.floorId, stage: r.stage, quantity: r.quantity })),
    } as never);
    if (error) throw refusal(error, "");
    await audit("material_required_updated", projectId, null, { rows: rows.length });
    return getMaterials(projectId);
  } catch (err) {
    return fail("plans", err, "Could not save the required quantities.");
  }
}
