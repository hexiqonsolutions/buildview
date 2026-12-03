import "server-only";

import { cache } from "react";
import { createServiceRoleClient } from "@/lib/supabase/admin";
import { fetchAllRows } from "@/lib/supabase/fetch-all";
import {
  normaliseSplit,
  v2ProjectCompletion,
  type Split,
  type V2Checklist,
  type V2Result,
} from "@/lib/progression/v2-completion";
import { FACADE_PHASE_STAGES, facadePercent, type FacadeCellRecord } from "@/lib/progression/facade";
import { isLevelType, type LevelType } from "@/lib/progression/levels";
import { faceCredit, type FaceRow } from "@/lib/progression/faces";

/**
 * Progression v2 data: a project's Inside / Outside / Site checklists with
 * phase weights, read in one pass. Callers check access first.
 */

export type V2ProjectData = {
  version: number;
  split: Split;
  verifiedOnly: boolean;
  floors: { id: string; name: string; buildingId: string; buildingName: string; sortKey: string; levelType: LevelType }[];
  buildings: { id: string; name: string }[];
  checklists: (V2Checklist & { id: string })[];
};

/** Project's progression version (1 = original lists, 2 = v2). 1 before migration 057. */
export async function getProgressionVersion(projectId: string): Promise<number> {
  const { data } = await createServiceRoleClient().from("projects").select("*").eq("id", projectId).maybeSingle();
  return Number((data as { progression_version?: number } | null)?.progression_version ?? 1);
}

export const loadV2ProjectData = cache(async (projectId: string): Promise<V2ProjectData | null> => {
  const admin = createServiceRoleClient();
  const [{ data: project }, { data: buildings }, { data: progressions }] = await Promise.all([
    admin.from("projects").select("*").eq("id", projectId).maybeSingle(),
    admin.from("buildings").select("id, name, sort_order").eq("project_id", projectId).is("deleted_at", null).order("sort_order").order("name"),
    admin
      .from("project_progressions")
      .select("*")
      .eq("project_id", projectId)
      .is("deleted_at", null),
  ]);
  if (!project) return null;
  const p = project as { progression_version?: number; progress_split?: unknown; progress_verified_only?: boolean };
  const buildingRows = (buildings ?? []) as { id: string; name: string; sort_order: number }[];
  const { data: floors } = buildingRows.length
    ? await admin
        .from("floors")
        .select("*")
        .in("building_id", buildingRows.map((b) => b.id))
        .is("deleted_at", null)
        .order("sort_order")
        .order("name")
    : { data: [] as { id: string; name: string; building_id: string; sort_order: number }[] };
  const buildingName = new Map(buildingRows.map((b) => [b.id, b.name]));
  const buildingOrder = new Map(buildingRows.map((b, i) => [b.id, i]));

  const progRows = (progressions ?? []) as Array<{
    id: string;
    floor_id: string | null;
    building_id: string | null;
    track: string;
    template_id: string;
    planned_start_date: string | null;
    planned_end_date: string | null;
  }>;
  const progIds = progRows.map((r) => r.id);
  const templateIds = [...new Set(progRows.map((r) => r.template_id))];

  const hasOutsideFloors = progRows.some((r) => r.track === "external_floor");
  const [stepsRes, tplRes, facadeRes, phasePlanRes, facesRes] = await Promise.all([
    progIds.length
      ? fetchAllRows((a, b) =>
          admin
            .from("project_progression_steps")
            .select("*")
            .in("progression_id", progIds)
            .order("id")
            .range(a, b)
        )
      : Promise.resolve({ data: [] as unknown[], error: null }),
    templateIds.length
      ? admin.from("progression_template_steps").select("*").in("template_id", templateIds)
      : Promise.resolve({ data: [] as unknown[] }),
    // Façade grid (migration 062); missing table = no façade data.
    admin.from("facade_cells" as never).select("building_id, floor_id, elevation, stage").eq("project_id", projectId),
    // Phase dates (migration 061).
    progIds.length
      ? admin.from("progression_phase_schedules" as never).select("progression_id, phase_number, planned_start, planned_end").in("progression_id", progIds)
      : Promise.resolve({ data: [] as unknown[], error: null }),
    // Faces of per-floor outside steps (migration 065).
    hasOutsideFloors
      ? fetchAllRows((a, b) =>
          admin.from("progression_step_faces" as never).select("step_id, face, state, done_date").eq("project_id", projectId).order("step_id").range(a, b)
        ).catch(() => ({ data: [] as unknown[], error: null }))
      : Promise.resolve({ data: [] as unknown[], error: null }),
  ]);
  const facesByStep = new Map<string, FaceRow[]>();
  for (const f of ((facesRes as { data: unknown }).data ?? []) as FaceRow[]) {
    facesByStep.set(f.step_id, [...(facesByStep.get(f.step_id) ?? []), f]);
  }
  const phasePlans = new Map(
    (((phasePlanRes as { data: unknown }).data ?? []) as Array<{ progression_id: string; phase_number: number; planned_start: string | null; planned_end: string | null }>).map(
      (x) => [`${x.progression_id}:${x.phase_number}`, x]
    )
  );
  const facadeRows = ((facadeRes as { data: unknown }).data ?? []) as Array<{ building_id: string; floor_id: string; elevation: string; stage: string }>;
  const floorIdsByBuilding = new Map<string, string[]>();
  // The façade grid covers floors above ground: basements have no façade.
  for (const f of (floors ?? []) as { id: string; building_id: string; level_type?: string | null }[]) {
    if (f.level_type === "basement") continue;
    floorIdsByBuilding.set(f.building_id, [...(floorIdsByBuilding.get(f.building_id) ?? []), f.id]);
  }
  const facadeByBuilding = new Map<string, number | null>();
  for (const b of buildingRows) {
    const cells: FacadeCellRecord[] = facadeRows
      .filter((c) => c.building_id === b.id)
      .map((c) => ({ floorId: c.floor_id, elevation: c.elevation, stage: c.stage }));
    facadeByBuilding.set(b.id, facadePercent(cells, floorIdsByBuilding.get(b.id) ?? []));
  }
  const tplSteps = new Map(
    ((tplRes.data ?? []) as Array<{ id: string; phase_number: number; phase_stage?: string | null; phase_weight?: number | null; hidden_at?: string | null }>).map((t) => [t.id, t])
  );

  const stepsByProg = new Map<string, unknown[]>();
  for (const s of stepsRes.data as Array<{ progression_id: string }>) {
    stepsByProg.set(s.progression_id, [...(stepsByProg.get(s.progression_id) ?? []), s]);
  }

  const perFloorOutside = new Set(progRows.filter((r) => r.track === "external_floor").map((r) => r.building_id));
  const checklists: V2ProjectData["checklists"] = progRows.map((r) => {
    const phases = new Map<number, V2Checklist["phases"][number]>();
    for (const raw of (stepsByProg.get(r.id) ?? []) as Array<{
      id: string;
      template_step_id: string;
      status: string;
      work_date: string | null;
      ended_at: string | null;
      completed_at: string | null;
      verification_status?: string | null;
      na?: boolean | null;
    }>) {
      const t = tplSteps.get(raw.template_step_id);
      if (!t || t.hidden_at) continue;
      const facade =
        r.track === "external" && r.building_id && !perFloorOutside.has(r.building_id) && FACADE_PHASE_STAGES.includes(t.phase_stage ?? "")
          ? (facadeByBuilding.get(r.building_id) ?? null)
          : null;
      const plan = phasePlans.get(`${r.id}:${t.phase_number}`);
      const phase = phases.get(t.phase_number) ?? {
        number: t.phase_number,
        weight: Number(t.phase_weight ?? 0),
        steps: [],
        override: facade,
        plannedStart: plan?.planned_start ?? null,
        plannedEnd: plan?.planned_end ?? null,
      };
      phase.steps.push({
        status: (raw.status as "pending" | "in_progress" | "completed") ?? "pending",
        doneDate: raw.work_date ?? (raw.ended_at ?? raw.completed_at)?.slice(0, 10) ?? null,
        verified: raw.verification_status === "verified",
        na: Boolean(raw.na),
        faces: r.track === "external_floor" ? faceCredit(facesByStep.get(raw.id) ?? []) : null,
      });
      phases.set(t.phase_number, phase);
    }
    return {
      id: r.id,
      scope: r.track === "external" ? "building" : r.track === "external_floor" ? "outside_floor" : r.track === "site" ? "site" : "floor",
      floorId: r.floor_id,
      buildingId: r.building_id,
      track: r.track,
      plannedStart: r.planned_start_date,
      plannedEnd: r.planned_end_date,
      phases: [...phases.values()].sort((a, b) => a.number - b.number),
    };
  });

  return {
    version: Number(p.progression_version ?? 1),
    split: normaliseSplit(p.progress_split),
    verifiedOnly: p.progress_verified_only === true,
    buildings: buildingRows.map((b) => ({ id: b.id, name: b.name })),
    floors: ((floors ?? []) as { id: string; name: string; building_id: string; sort_order: number; level_type?: string | null }[])
      .map((f) => ({
        id: f.id,
        name: f.name,
        levelType: isLevelType(f.level_type) ? f.level_type : ("typical" as LevelType),
        buildingId: f.building_id,
        buildingName: buildingName.get(f.building_id) ?? "Building",
        sortKey: `${String(buildingOrder.get(f.building_id) ?? 0).padStart(4, "0")}:${String(f.sort_order).padStart(6, "0")}`,
      }))
      .sort((a, b) => a.sortKey.localeCompare(b.sortKey)),
    checklists,
  };
});

/** v2 completion for a project on a date (zones override a floor's Inside %). */
export function v2CompletionFor(
  data: V2ProjectData,
  date: string,
  options: { asOf?: boolean; zoneActual?: Map<string, number>; zonePlanned?: Map<string, number> } = {}
): V2Result {
  return v2ProjectCompletion({
    checklists: data.checklists,
    floorIds: data.floors.map((f) => f.id),
    buildingIds: data.buildings.map((b) => b.id),
    split: data.split,
    date,
    verifiedOnly: data.verifiedOnly,
    asOf: options.asOf,
    zoneActual: options.zoneActual,
    zonePlanned: options.zonePlanned,
  });
}
