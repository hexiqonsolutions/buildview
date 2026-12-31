import "server-only";
import { createServiceRoleClient } from "@/lib/supabase/admin";
import { fetchAllRows } from "@/lib/supabase/fetch-all";
import { canViewProject, getActiveActor } from "@/lib/auth/project-access";
import { canEditProgression, canVerifyProgression } from "@/lib/auth/roles";
import { isConstructionProjectForProgression } from "@/lib/data/progression";
import { logAuditEvent } from "@/lib/activity/audit";
import { getErrorMessage, PublicError } from "@/lib/errors/public";
import { logServerError } from "@/lib/errors/server";
import type { MaterialRef } from "@/lib/validations/materials";
import { catalogMaterial, type MaterialStage } from "@/lib/materials/catalog";
import { formatQty } from "@/lib/materials/stock";
import type { UserRole } from "@/lib/types";

/** Shared by the materials register and the calculator. Not server actions: callers check access first. */

export type Result<T> = { ok: true; data: T } | { ok: false; error: string };
export type MaterialFloor = { id: string; name: string; label: string };

export async function access(projectId: string, need: "view" | "record" | "manage") {
  const actor = await getActiveActor();
  if (!actor) throw new PublicError("You must be signed in.");
  const role = actor.role as UserRole;
  const [canView, isConstruction] = await Promise.all([canViewProject(actor, projectId), isConstructionProjectForProgression(projectId)]);
  if (!canView) throw new PublicError("You don't have access to this project.");
  if (!isConstruction) throw new PublicError("Materials are for Construction Intelligence projects.");
  const canRecord = canEditProgression(role);
  const canManage = canVerifyProgression(role);
  if (need === "record" && !canRecord) throw new PublicError("You can view materials but not add entries.");
  if (need === "manage" && !canManage) throw new PublicError("Only the Client Admin or BuildView can do this.");
  return { userId: actor.userId, canRecord, canManage };
}

export function fail(scope: string, err: unknown, fallback: string): { ok: false; error: string } {
  if (!(err instanceof PublicError)) logServerError(`materials:${scope}`, err);
  return { ok: false, error: getErrorMessage(err, fallback) };
}

/** Database refusals (BV_…) in plain words. */
export function refusal(error: { message?: string }, unit: string): Error {
  const [, code, value] = /(BV_[A-Z_]+)(?::(-?[\d.]+))?/.exec(error.message ?? "") ?? [];
  const amount = formatQty(Number(value ?? 0), unit);
  switch (code) {
    case "BV_STOCK":
      return new PublicError(`Only ${amount} in stock. Record the inward first, or correct the quantity.`);
    case "BV_RETURN":
      return new PublicError(`Only ${amount} is out, so you can't return more than that.`);
    case "BV_SAME":
      return new PublicError("The count matches the register, so there is nothing to change.");
    case "BV_IN_USE":
      return new PublicError("This can't be cancelled because later entries depend on it. Cancel those first.");
    case "BV_CANCELLED":
      return new PublicError("This entry is already cancelled.");
    case "BV_NOT_FOUND":
      return new PublicError("Not found in this project.");
    default:
      return error as Error;
  }
}

export async function loadFloors(projectId: string): Promise<MaterialFloor[]> {
  const admin = createServiceRoleClient();
  const { data: buildings, error } = await admin
    .from("buildings")
    .select("id, name, sort_order")
    .eq("project_id", projectId)
    .is("deleted_at", null);
  if (error) throw error;
  if (!buildings?.length) return [];
  const sorted = [...buildings].sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name));
  const { data: floors, error: floorError } = await admin
    .from("floors")
    .select("id, name, building_id, sort_order")
    .in("building_id", sorted.map((b) => b.id))
    .is("deleted_at", null);
  if (floorError) throw floorError;
  return sorted.flatMap((b) =>
    (floors ?? [])
      .filter((f) => f.building_id === b.id)
      .sort((x, y) => x.sort_order - y.sort_order)
      .map((f) => ({ id: f.id, name: f.name, label: sorted.length > 1 ? `${b.name} · ${f.name}` : f.name }))
  );
}

export async function assertFloors(projectId: string, ids: (string | null)[]) {
  const wanted = ids.filter((id): id is string => Boolean(id));
  if (wanted.length === 0) return;
  const valid = new Set((await loadFloors(projectId)).map((f) => f.id));
  if (wanted.some((id) => !valid.has(id))) throw new PublicError("That floor is not in this project.");
}

export type MaterialRow = {
  id: string;
  catalog_key: string | null;
  name: string;
  category: MaterialStage;
  unit: string;
  returnable: boolean;
  low_stock: number | null;
};

export async function findMaterial(projectId: string, id: string): Promise<MaterialRow> {
  const { data, error } = await createServiceRoleClient()
    .from("project_materials" as never)
    .select("*")
    .eq("id", id)
    .eq("project_id", projectId)
    .maybeSingle();
  if (error) throw error;
  if (!data) throw new PublicError("That material is not in this project.");
  return data as unknown as MaterialRow;
}

/** The project's materials for these refs, adding any that are new to the project. */
export async function ensureMaterials(projectId: string, userId: string, refs: MaterialRef[]): Promise<MaterialRow[]> {
  const admin = createServiceRoleClient();
  const load = async () => {
    const { data, error } = await fetchAllRows<MaterialRow>((from, to) =>
      admin.from("project_materials" as never).select("*").eq("project_id", projectId).order("id").range(from, to)
    );
    if (error) throw error;
    return data;
  };
  const wanted = refs.map((ref) => {
    if ("materialId" in ref) return ref;
    if ("catalogKey" in ref) {
      const item = catalogMaterial(ref.catalogKey);
      if (!item) throw new PublicError("Choose a material from the list.");
      return { catalog_key: item.key, name: item.name, category: item.category, unit: ref.unit as string, returnable: Boolean(item.returnable) };
    }
    return { catalog_key: null, name: ref.name.replace(/\s+/g, " "), category: ref.category, unit: ref.unit as string, returnable: ref.returnable };
  });

  let rows = await load();
  const byName = (name: string) => rows.find((r) => r.name.toLowerCase() === name.toLowerCase());
  const missing = new Map<string, Record<string, unknown>>();
  for (const w of wanted) {
    if (!("materialId" in w) && !byName(w.name)) missing.set(w.name.toLowerCase(), { ...w, project_id: projectId, created_by: userId });
  }
  if (missing.size > 0) {
    const { error } = await admin.from("project_materials" as never).insert([...missing.values()] as never);
    // 23505: someone added the same material a moment ago; the reload finds it.
    if (error && error.code !== "23505") throw error;
    rows = await load();
  }
  return wanted.map((w) => {
    const row = "materialId" in w ? rows.find((r) => r.id === w.materialId) : byName(w.name);
    if (!row) throw new PublicError("That material is not in this project. Please try again.");
    if (!("materialId" in w) && row.unit !== w.unit) throw new PublicError(`${row.name} is kept in ${row.unit} in this project, not ${w.unit}.`);
    return row;
  });
}

/** The change is already saved, so a failed log line must not report it as failed. */
export async function audit(action: string, projectId: string, entityId: string | null, metadata: Record<string, string | number>) {
  try {
    await logAuditEvent({ action, entityType: "material", entityId, projectId, metadata });
  } catch (err) {
    logServerError("materials:audit", err);
  }
}
