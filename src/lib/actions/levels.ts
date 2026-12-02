"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createServiceRoleClient } from "@/lib/supabase/admin";
import { canViewProject, getActiveActor } from "@/lib/auth/project-access";
import { canVerifyProgression, isBuildViewStaffRole } from "@/lib/auth/roles";
import { getErrorMessage, PublicError } from "@/lib/errors/public";
import { logServerError } from "@/lib/errors/server";
import { validate } from "@/lib/validations/parse";
import { getProgressionVersion } from "@/lib/data/progression-v2";
import {
  LEVEL_RANK,
  LEVEL_TYPES,
  guessLevelType,
  isLevelType,
  quickSetupLevels,
  type LevelType,
} from "@/lib/progression/levels";
import type { UserRole } from "@/lib/types";

/**
 * Buildings' levels (migration 063): type, order, quick setup. BuildView
 * staff and Client Admins of the project. Each change re-syncs the v2
 * checklists so a level gets the lists for its type.
 */

export type BuildingLevels = {
  id: string;
  name: string;
  levels: { id: string; name: string; levelType: LevelType; sortOrder: number }[];
};

type Result<T> = { ok: true; data: T } | { ok: false; error: string };

const uuid = z.string().uuid();
const levelType = z.enum(LEVEL_TYPES);
const name = z.string().trim().min(1, "Enter a name.").max(60);

async function manager(projectId: string) {
  const actor = await getActiveActor();
  if (!actor) throw new PublicError("You must be signed in.");
  const role = actor.role as UserRole;
  if (!canVerifyProgression(role)) throw new PublicError("Only a Client Admin or BuildView can change levels.");
  if (!isBuildViewStaffRole(role) && !(await canViewProject(actor, projectId))) throw new PublicError("You don't have access to this project.");
  return actor;
}

const fail = (scope: string, err: unknown, fallback: string): { ok: false; error: string } => {
  logServerError(`levels:${scope}`, err);
  return { ok: false, error: getErrorMessage(err, fallback) };
};

type FloorRow = { id: string; name: string; level_type?: string | null; sort_order: number; building_id: string; deleted_at?: string | null };

async function buildingOf(projectId: string, buildingId: string) {
  const { data } = await createServiceRoleClient()
    .from("buildings")
    .select("id, name")
    .eq("id", buildingId)
    .eq("project_id", projectId)
    .is("deleted_at", null)
    .maybeSingle();
  if (!data) throw new PublicError("Building not found.");
  return data as { id: string; name: string };
}

async function floorsOf(buildingId: string, includeDeleted = false): Promise<FloorRow[]> {
  let q = createServiceRoleClient().from("floors").select("*").eq("building_id", buildingId);
  if (!includeDeleted) q = q.is("deleted_at", null);
  const { data, error } = await q;
  if (error) throw error;
  return (data ?? []) as FloorRow[];
}

const typeOf = (f: FloorRow): LevelType => (isLevelType(f.level_type) ? f.level_type : "typical");

/** Save sort_order 1…n in the given order (only rows that changed). */
async function saveOrder(rows: FloorRow[]) {
  const admin = createServiceRoleClient();
  await Promise.all(
    rows.map((f, i) => (f.sort_order === i + 1 ? null : admin.from("floors").update({ sort_order: i + 1 } as never).eq("id", f.id))).filter(Boolean)
  );
}

/** Bottom to top: by level type, then the current order. */
function ordered(rows: FloorRow[], key: (f: FloorRow) => number = (f) => f.sort_order): FloorRow[] {
  return [...rows].sort((a, b) => LEVEL_RANK[typeOf(a)] - LEVEL_RANK[typeOf(b)] || key(a) - key(b));
}

async function afterChange(projectId: string) {
  if ((await getProgressionVersion(projectId)) === 2) {
    const { error } = await createServiceRoleClient().rpc("reconcile_progression_v2" as never, { p_project: projectId, p_actor: null } as never);
    if (error) logServerError("levels:reconcile", error);
  }
  revalidatePath(`/dashboard/projects/${projectId}`);
  revalidatePath(`/admin/projects/${projectId}`);
}

function missingColumn(err: unknown): boolean {
  return /level_type/.test((err as { message?: string })?.message ?? "");
}

// ------------------------------------------------------------------ read

export async function getBuildingLevels(projectId: string): Promise<Result<BuildingLevels[]>> {
  try {
    if (!validate(uuid, projectId).success) return { ok: false, error: "Invalid project." };
    await manager(projectId);
    const admin = createServiceRoleClient();
    const { data: buildings } = await admin
      .from("buildings")
      .select("id, name, sort_order")
      .eq("project_id", projectId)
      .is("deleted_at", null)
      .order("sort_order")
      .order("name");
    const rows = (buildings ?? []) as { id: string; name: string }[];
    const { data: floors } = rows.length
      ? await admin.from("floors").select("*").in("building_id", rows.map((b) => b.id)).is("deleted_at", null)
      : { data: [] };
    return {
      ok: true,
      data: rows.map((b) => ({
        id: b.id,
        name: b.name,
        levels: ordered(((floors ?? []) as FloorRow[]).filter((f) => f.building_id === b.id)).map((f) => ({
          id: f.id,
          name: f.name,
          levelType: typeOf(f),
          sortOrder: f.sort_order,
        })),
      })),
    };
  } catch (err) {
    return fail("read", err, "Could not load the levels.");
  }
}

// ----------------------------------------------------------------- write

const quickSchema = z
  .object({
    projectId: uuid,
    buildingId: uuid,
    basements: z.number().int().min(0).max(10),
    stilt: z.boolean(),
    ground: z.boolean(),
    podiums: z.number().int().min(0).max(10),
    floors: z.number().int().min(0).max(150),
    refuge: z.array(z.number().int().min(1).max(150)).max(20),
    terrace: z.boolean(),
  })
  .strict();

/**
 * Create the building's levels in one go. Levels that already exist (same
 * name) keep their work and get the type; nothing is deleted.
 */
export async function quickSetupBuildingLevels(input: unknown): Promise<Result<{ created: number; updated: number }>> {
  const parsed = validate(quickSchema, input);
  if (!parsed.success) return { ok: false, error: parsed.error };
  const d = parsed.data;
  try {
    await manager(d.projectId);
    await buildingOf(d.projectId, d.buildingId);
    const plan = quickSetupLevels(d);
    if (plan.length === 0) return { ok: false, error: "Add at least one level." };
    const admin = createServiceRoleClient();
    const all = await floorsOf(d.buildingId, true);
    const byName = new Map<string, FloorRow>();
    for (const f of all) {
      const k = f.name.trim().toLowerCase();
      const cur = byName.get(k);
      // Prefer the active row over a deleted one with the same name.
      if (!cur || (cur.deleted_at && !f.deleted_at)) byName.set(k, f);
    }
    let created = 0;
    let updated = 0;
    const planIndex = new Map<string, number>();
    for (const [i, level] of plan.entries()) {
      const existing = byName.get(level.name.toLowerCase());
      if (existing) {
        if (typeOf(existing) !== level.type || existing.deleted_at) {
          const { error } = await admin.from("floors").update({ level_type: level.type, deleted_at: null } as never).eq("id", existing.id);
          if (error) throw error;
          updated += 1;
        }
        planIndex.set(existing.id, i);
      } else {
        const { data, error } = await admin
          .from("floors")
          .insert({ building_id: d.buildingId, name: level.name, level_type: level.type, sort_order: 100_000 + i } as never)
          .select("id")
          .single();
        if (error) throw error;
        planIndex.set((data as { id: string }).id, i);
        created += 1;
      }
    }
    // Order: the plan's levels in plan order; other levels by type, after.
    const fresh = await floorsOf(d.buildingId);
    await saveOrder(ordered(fresh, (f) => planIndex.get(f.id) ?? 1_000 + f.sort_order));
    await afterChange(d.projectId);
    return { ok: true, data: { created, updated } };
  } catch (err) {
    if (missingColumn(err)) return { ok: false, error: "Level types need database migration 063. Run it in Supabase first." };
    return fail("quick", err, "Could not set up the levels.");
  }
}

const addSchema = z.object({ projectId: uuid, buildingId: uuid, name, levelType }).strict();

export async function addLevel(input: unknown): Promise<Result<{ id: string }>> {
  const parsed = validate(addSchema, input);
  if (!parsed.success) return { ok: false, error: parsed.error };
  const d = parsed.data;
  try {
    await manager(d.projectId);
    await buildingOf(d.projectId, d.buildingId);
    const all = await floorsOf(d.buildingId, true);
    const same = all.find((f) => f.name.trim().toLowerCase() === d.name.toLowerCase());
    if (same && !same.deleted_at) return { ok: false, error: `"${d.name}" already exists in this building.` };
    const admin = createServiceRoleClient();
    let id: string;
    if (same) {
      const { error } = await admin.from("floors").update({ deleted_at: null, level_type: d.levelType, sort_order: 100_000 } as never).eq("id", same.id);
      if (error) throw error;
      id = same.id;
    } else {
      const { data, error } = await admin
        .from("floors")
        .insert({ building_id: d.buildingId, name: d.name, level_type: d.levelType, sort_order: 100_000 } as never)
        .select("id")
        .single();
      if (error) throw error;
      id = (data as { id: string }).id;
    }
    await saveOrder(ordered(await floorsOf(d.buildingId)));
    await afterChange(d.projectId);
    return { ok: true, data: { id } };
  } catch (err) {
    if (missingColumn(err)) return { ok: false, error: "Level types need database migration 063. Run it in Supabase first." };
    return fail("add", err, "Could not add the level.");
  }
}

const updateSchema = z
  .object({ projectId: uuid, floorId: uuid, name: name.optional(), levelType: levelType.optional(), move: z.enum(["up", "down"]).optional() })
  .strict();

/** Rename, change type (the level moves to its place and gets its lists) or move up / down. */
export async function updateLevel(input: unknown): Promise<Result<{ ok: true }>> {
  const parsed = validate(updateSchema, input);
  if (!parsed.success) return { ok: false, error: parsed.error };
  const d = parsed.data;
  try {
    await manager(d.projectId);
    const admin = createServiceRoleClient();
    const { data: floor } = await admin.from("floors").select("*").eq("id", d.floorId).is("deleted_at", null).maybeSingle();
    if (!floor) throw new PublicError("Level not found.");
    const f = floor as FloorRow;
    await buildingOf(d.projectId, f.building_id);
    const siblings = await floorsOf(f.building_id);

    if (d.name && d.name !== f.name) {
      if (siblings.some((x) => x.id !== f.id && x.name.trim().toLowerCase() === d.name!.toLowerCase())) {
        return { ok: false, error: `"${d.name}" already exists in this building.` };
      }
      const { error } = await admin.from("floors").update({ name: d.name } as never).eq("id", f.id);
      if (error) throw error;
    }
    if (d.levelType && d.levelType !== typeOf(f)) {
      const { error } = await admin.from("floors").update({ level_type: d.levelType } as never).eq("id", f.id);
      if (error) throw error;
      const fresh = await floorsOf(f.building_id);
      await saveOrder(ordered(fresh));
      await afterChange(d.projectId);
      return { ok: true, data: { ok: true } };
    }
    if (d.move) {
      const list = ordered(siblings);
      const i = list.findIndex((x) => x.id === f.id);
      const j = d.move === "up" ? i + 1 : i - 1; // "up" = higher in the building
      const other = list[j];
      if (!other || LEVEL_RANK[typeOf(other)] !== LEVEL_RANK[typeOf(f)]) {
        return { ok: false, error: "A level stays with its type (e.g. basements below ground). Change its type to move it further." };
      }
      [list[i], list[j]] = [list[j], list[i]];
      await saveOrder(list);
    }
    revalidatePath(`/dashboard/projects/${d.projectId}`);
    revalidatePath(`/admin/projects/${d.projectId}`);
    return { ok: true, data: { ok: true } };
  } catch (err) {
    if (missingColumn(err)) return { ok: false, error: "Level types need database migration 063. Run it in Supabase first." };
    return fail("update", err, "Could not change the level.");
  }
}

const deleteSchema = z.object({ projectId: uuid, floorId: uuid }).strict();

/** Remove a level (soft delete; its checklists are archived with it). */
export async function deleteLevel(input: unknown): Promise<Result<{ ok: true }>> {
  const parsed = validate(deleteSchema, input);
  if (!parsed.success) return { ok: false, error: parsed.error };
  const d = parsed.data;
  try {
    await manager(d.projectId);
    const admin = createServiceRoleClient();
    const { data: floor } = await admin.from("floors").select("id, building_id").eq("id", d.floorId).is("deleted_at", null).maybeSingle();
    if (!floor) throw new PublicError("Level not found.");
    await buildingOf(d.projectId, (floor as { building_id: string }).building_id);
    const now = new Date().toISOString();
    const { error } = await admin.from("floors").update({ deleted_at: now } as never).eq("id", d.floorId);
    if (error) throw error;
    await admin.from("project_progressions").update({ deleted_at: now } as never).eq("floor_id", d.floorId).is("deleted_at", null);
    revalidatePath(`/dashboard/projects/${d.projectId}`);
    revalidatePath(`/admin/projects/${d.projectId}`);
    return { ok: true, data: { ok: true } };
  } catch (err) {
    return fail("delete", err, "Could not remove the level.");
  }
}

/** Suggested type for a name typed in the add form. */
export async function suggestLevelType(levelName: string): Promise<LevelType> {
  return guessLevelType(levelName);
}
