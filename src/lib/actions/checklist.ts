"use server";

import { z } from "zod";
import type { LevelType } from "@/lib/progression/levels";
import { createServiceRoleClient } from "@/lib/supabase/admin";
import { canViewProject, getActiveActor } from "@/lib/auth/project-access";
import { canEditProgression, canVerifyProgression, canViewProgression, isBuildViewStaffRole } from "@/lib/auth/roles";
import { isConstructionProjectForProgression } from "@/lib/data/progression";
import { loadV2ProjectData, v2CompletionFor } from "@/lib/data/progression-v2";
import { groupPercent } from "@/lib/progression/v2-completion";
import { loadZoneData, zoneFloorResults } from "@/lib/data/zone-progress";
import { notifyProjectTeam } from "@/lib/notifications/team";
import { logAuditEvent } from "@/lib/activity/audit";
import { getErrorMessage, PublicError } from "@/lib/errors/public";
import { logServerError } from "@/lib/errors/server";
import { validate } from "@/lib/validations/parse";
import { todayInIndia } from "@/lib/progression/checklist-completion";
import { plannedPercent } from "@/lib/progression/completion";
import { FACADE_ELEVATIONS, FACADE_PHASE_STAGES, facadePercent } from "@/lib/progression/facade";
import { FACES, faceCredit, stepFaces, type Face, type FaceRow, type FaceState } from "@/lib/progression/faces";
import { stepCredit } from "@/lib/progression/v2-completion";
import { STORAGE_BUCKETS, type UserRole } from "@/lib/types";

/**
 * Progression v2 checklist (the simple screen): Inside per floor, Outside per
 * floor (ticked by face) and per building, Site works per project.
 * One action per step: Start → Done.
 */

export type ChecklistScope =
  | { kind: "floor"; floorId: string }
  | { kind: "outside_floor"; floorId: string }
  | { kind: "building"; buildingId: string }
  | { kind: "site" };

export type ChecklistStep = {
  id: string;
  title: string;
  status: "pending" | "in_progress" | "completed";
  na: boolean;
  photoExpected: boolean;
  startedAt: string | null;
  startedBy: string | null;
  endedAt: string | null;
  endedBy: string | null;
  photos: { start: number; end: number };
  verification: "verified" | "rejected" | null;
  verifiedBy: string | null;
  verificationNote: string | null;
  /** Day the work was done (YYYY-MM-DD). */
  workDate: string | null;
  note: string | null;
  /** 360 scan linked as evidence. */
  evidence: { id: string; name: string; url: string } | null;
  /** Per-floor outside steps: Front / Rear / Left / Right (065). */
  faces: Record<Face, FaceState | null> | null;
};

export type ChecklistList = {
  progressionId: string;
  templateId: string;
  name: string;
  track: string;
  percent: number | null;
  plannedStart: string | null;
  plannedEnd: string | null;
  /** Planned % today from the dates (null when no dates). */
  plannedPercent: number | null;
};

export type ChecklistScan = { id: string; name: string; date: string | null; url: string };

export type ChecklistPhase = {
  key: string;
  name: string;
  weight: number;
  percent: number | null;
  steps: ChecklistStep[];
  /** The checklist this phase belongs to, and its number there (for planned dates). */
  progressionId: string;
  phaseNumber: number;
  plannedStart: string | null;
  plannedEnd: string | null;
  plannedPercent: number | null;
};

export type ChecklistOverview = {
  projectId: string;
  version: number;
  canEdit: boolean;
  canVerify: boolean;
  canManage: boolean;
  percent: number;
  parts: { inside: number; outside: number; site: number };
  split: { inside: number; outside: number; site: number };
  floors: { id: string; label: string; buildingName: string; percent: number; levelType: LevelType }[];
  buildings: { id: string; name: string; percent: number }[];
  /** Floors with an outside list (065), with their outside %. */
  outsideFloors: { id: string; name: string; buildingId: string; percent: number }[];
  /** Structure, Finishing, Outside and Site across the project, for the overview. */
  stages: ChecklistStageSummary[];
};

export type ChecklistStageSummary = {
  key: "structure" | "finishing" | "outside" | "site";
  label: string;
  percent: number;
  done: number;
  inProgress: number;
  total: number;
  /** How many floors / buildings have this list. */
  places: number;
};

export type ChecklistView = {
  title: string;
  percent: number;
  /** Lists shown here (Structure + Finishing on a floor) with their dates. */
  lists: ChecklistList[];
  /** 360 scans of this floor / building / site, for evidence. */
  scans: ChecklistScan[];
  phases: ChecklistPhase[];
  nextStepId: string | null;
  /** Outside (whole building): every floor's outside, face by face (065). */
  facade: ChecklistFacade | null;
};

export type ChecklistFacade = {
  buildingId: string;
  /** The per-floor layers (plaster, waterproofing, …) by phase number. */
  layers: { number: number; name: string }[];
  /** Top floor first, as the scaffold comes down. */
  floors: { id: string; name: string; percent: number }[];
  /** `${floorId}:${layerNumber}` → faces. Missing = no list on that floor. */
  cells: Record<string, Record<Face, FaceState | null>>;
  /** `${floorId}:${layerNumber}` → step id, for ticking from the grid. */
  steps: Record<string, string>;
  /** `${floorId}:${layerNumber}` → done (all sides) and its check. */
  info: Record<string, { done: boolean; verification: "verified" | "rejected" | null }>;
  /** The per-floor outside list(s) these floors use, for Edit steps. */
  templates: { templateId: string; name: string }[];
};

type Result<T> = { ok: true; data: T } | { ok: false; error: string };

const uuid = z.string().uuid();
const scopeSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("floor"), floorId: uuid }).strict(),
  z.object({ kind: z.literal("outside_floor"), floorId: uuid }).strict(),
  z.object({ kind: z.literal("building"), buildingId: uuid }).strict(),
  z.object({ kind: z.literal("site") }).strict(),
]);

async function access(projectId: string) {
  const actor = await getActiveActor();
  if (!actor) throw new PublicError("You must be signed in.");
  const role = actor.role as UserRole;
  if (!canViewProgression(role)) throw new PublicError("You don't have access to this project.");
  const [canView, isConstruction] = await Promise.all([canViewProject(actor, projectId), isConstructionProjectForProgression(projectId)]);
  if (!canView) throw new PublicError("You don't have access to this project.");
  if (!isConstruction) throw new PublicError("Progression is for Construction Intelligence projects.");
  return { actor, role };
}

const fail = (scope: string, err: unknown, fallback: string) => {
  logServerError(`checklist:${scope}`, err);
  return { ok: false as const, error: getErrorMessage(err, fallback) };
};

// ------------------------------------------------------------------ read

export async function getChecklistOverview(projectId: string): Promise<Result<ChecklistOverview>> {
  try {
    if (!validate(uuid, projectId).success) return { ok: false, error: "Invalid project." };
    const { role } = await access(projectId);
    const data = await loadV2ProjectData(projectId);
    if (!data) return { ok: false, error: "Project not found." };
    const today = todayInIndia();
    const zones = new Map<string, number>();
    const zoneData = (await loadZoneData([projectId]).catch(() => new Map())).get(projectId);
    for (const [floorId, r] of zoneFloorResults(zoneData, today, data.verifiedOnly)) zones.set(floorId, r.percent);
    const r = v2CompletionFor(data, today, { zoneActual: zones });
    const floorPct = new Map(r.floors.map((f) => [f.floorId, f.actual]));
    const buildingPct = new Map(r.buildings.map((b) => [b.buildingId, b.actual]));
    return {
      ok: true,
      data: {
        projectId,
        version: data.version,
        canEdit: canEditProgression(role),
        canVerify: canVerifyProgression(role),
        canManage: canVerifyProgression(role),
        percent: r.actual,
        parts: { inside: r.parts.inside.actual, outside: r.parts.outside.actual, site: r.parts.site.actual },
        split: r.split,
        floors: data.floors.map((f) => ({ id: f.id, label: `${f.buildingName} · ${f.name}`, buildingName: f.buildingName, percent: floorPct.get(f.id) ?? 0, levelType: f.levelType })),
        buildings: data.buildings.map((b) => ({ id: b.id, name: b.name, percent: buildingPct.get(b.id) ?? 0 })),
        outsideFloors: data.floors.flatMap((f) => {
          const lists = data.checklists.filter((cl) => cl.scope === "outside_floor" && cl.floorId === f.id);
          return lists.length ? [{ id: f.id, name: f.name, buildingId: f.buildingId, percent: groupPercent(lists, null, data.verifiedOnly) ?? 0 }] : [];
        }),
        stages: (() => {
          const count = (lists: typeof data.checklists) => {
            const steps = lists.flatMap((cl) => cl.phases.flatMap((ph) => ph.steps)).filter((st) => !st.na);
            return {
              done: steps.filter((st) => st.status === "completed").length,
              inProgress: steps.filter((st) => st.status === "in_progress").length,
              total: steps.length,
            };
          };
          // A track's % across every floor (floors without it count as 0%).
          const byFloors = (track: string) => {
            const lists = data.checklists.filter((cl) => cl.track === track);
            const values = data.floors.map((f) => groupPercent(lists.filter((cl) => cl.floorId === f.id), null, data.verifiedOnly) ?? 0);
            return {
              percent: values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0,
              places: new Set(lists.map((cl) => cl.floorId)).size,
              ...count(lists),
            };
          };
          const outsideLists = data.checklists.filter((cl) => cl.scope === "building" || cl.scope === "outside_floor");
          const siteLists = data.checklists.filter((cl) => cl.scope === "site");
          return [
            { key: "structure" as const, label: "Structure", ...byFloors("pre_slab") },
            { key: "finishing" as const, label: "Finishing", ...byFloors("post_slab") },
            { key: "outside" as const, label: "Outside", percent: r.parts.outside.actual, places: new Set(outsideLists.map((cl) => cl.buildingId)).size, ...count(outsideLists) },
            { key: "site" as const, label: "Site works", percent: r.parts.site.actual, places: siteLists.length ? 1 : 0, ...count(siteLists) },
          ];
        })(),
      },
    };
  } catch (err) {
    return fail("overview", err, "Could not load the checklist.");
  }
}

export async function getChecklist(input: { projectId: string; scope: ChecklistScope }): Promise<Result<ChecklistView>> {
  const scope = validate(scopeSchema, input?.scope);
  if (!validate(uuid, input?.projectId).success || !scope.success) return { ok: false, error: "Invalid checklist." };
  try {
    const admin = createServiceRoleClient();
    let q = admin.from("project_progressions").select("*").eq("project_id", input.projectId).is("deleted_at", null);
    const sc = scope.data;
    if (sc.kind === "floor") q = q.eq("floor_id", sc.floorId).in("track", ["pre_slab", "post_slab"]);
    else if (sc.kind === "outside_floor") q = q.eq("floor_id", sc.floorId).eq("track", "external_floor" as never);
    else if (sc.kind === "building") q = q.eq("building_id", sc.buildingId).eq("track", "external" as never);
    else q = q.eq("track", "site" as never);
    // 360 scans for this scope (evidence is locked to the same floor / building / site).
    let scansQ = admin.from("project_tours").select("*").eq("project_id", input.projectId).is("deleted_at", null);
    if (sc.kind === "floor" || sc.kind === "outside_floor") scansQ = scansQ.eq("floor_id", sc.floorId);
    else if (sc.kind === "building") scansQ = scansQ.eq("building_id", sc.buildingId).is("floor_id", null);
    else scansQ = scansQ.is("floor_id", null).is("building_id", null);
    // One round trip: permission check, checklists and scans together.
    const [, { data: progs }, { data: scanRows }] = await Promise.all([access(input.projectId), q, scansQ]);
    const progRows = ((progs ?? []) as Array<{ id: string; track: string; template_id: string; planned_start_date: string | null; planned_end_date: string | null }>).sort(
      (a, b) => (a.track === "pre_slab" ? 0 : 1) - (b.track === "pre_slab" ? 0 : 1)
    );
    if (progRows.length === 0) return { ok: true, data: { title: "", percent: 0, lists: [], scans: [], phases: [], nextStepId: null, facade: null } };
    const templateIds = [...new Set(progRows.map((p) => p.template_id))];
    const [{ data: steps }, { data: tpl }, { data: tplRows }, phasePlanRes, facadeFloorsRes, facadeProgsRes] = await Promise.all([
      admin.from("project_progression_steps").select("*").in("progression_id", progRows.map((p) => p.id)),
      admin.from("progression_template_steps").select("*").in("template_id", templateIds),
      admin.from("progression_templates").select("id, name").in("id", templateIds),
      // Missing until migration 061 runs: then no phase dates, no error.
      admin
        .from("progression_phase_schedules" as never)
        .select("progression_id, phase_number, planned_start, planned_end")
        .in("progression_id", progRows.map((p) => p.id)),
      sc.kind === "building"
        ? admin.from("floors").select("*").eq("building_id", sc.buildingId).is("deleted_at", null).order("sort_order")
        : Promise.resolve({ data: [] as { id: string; name: string; sort_order: number }[] }),
      sc.kind === "building"
        ? admin
            .from("project_progressions")
            .select("id, floor_id, template_id")
            .eq("project_id", input.projectId)
            .eq("building_id", sc.buildingId)
            .eq("track", "external_floor" as never)
            .is("deleted_at", null)
        : Promise.resolve({ data: [] as unknown[] }),
    ]);
    // Faces of this list's steps (outside per floor, 065).
    const facesOf = new Map<string, FaceRow[]>();
    if (sc.kind === "outside_floor" && (steps ?? []).length) {
      const { data: faceRows } = await admin
        .from("progression_step_faces" as never)
        .select("step_id, face, state, done_date")
        .in("step_id", ((steps ?? []) as { id: string }[]).map((x) => x.id));
      for (const f of (faceRows ?? []) as FaceRow[]) facesOf.set(f.step_id, [...(facesOf.get(f.step_id) ?? []), f]);
    }
    // Whole building: every floor's outside, face by face. Basements have no façade.
    const facadeFloors = ((facadeFloorsRes.data ?? []) as { id: string; name: string; sort_order: number; level_type?: string | null }[])
      .filter((f) => f.level_type !== "basement")
      .reverse();
    const facade =
      sc.kind === "building"
        ? await facadeOverview(admin, input.projectId, sc.buildingId, facadeFloors, (facadeProgsRes.data ?? []) as Array<{ id: string; floor_id: string; template_id: string }>)
        : null;
    // Before migration 065 the building list's plaster phase still takes its % from the 062 grid.
    const legacyCells =
      sc.kind === "building" && !facade
        ? ((((await admin.from("facade_cells" as never).select("floor_id, elevation, stage").eq("building_id", sc.buildingId)).data ?? []) as Array<{
            floor_id: string;
            elevation: string;
            stage: string;
          }>).map((c) => ({ floorId: c.floor_id, elevation: c.elevation, stage: c.stage })))
        : [];
    const facadeValue = sc.kind === "building" && !facade ? facadePercent(legacyCells, facadeFloors.map((f) => f.id)) : null;
    let facadePhase: { key: string; name: string } | null = null;
    const phasePlans = new Map(
      (((phasePlanRes as { data: unknown }).data ?? []) as Array<{ progression_id: string; phase_number: number; planned_start: string | null; planned_end: string | null }>).map(
        (x) => [`${x.progression_id}:${x.phase_number}`, x]
      )
    );
    const today = todayInIndia();
    const tplName = new Map(((tplRows ?? []) as { id: string; name: string }[]).map((t) => [t.id, t.name]));
    const tplById = new Map(
      ((tpl ?? []) as Array<{ id: string; title: string; phase_number: number; phase_name: string; phase_stage?: string | null; phase_weight?: number | null; photo_expected?: boolean; hidden_at?: string | null; step_number: number }>).map((t) => [t.id, t])
    );
    const stepRows = (steps ?? []) as Array<{
      id: string;
      progression_id: string;
      template_step_id: string;
      status: string;
      started_at: string | null;
      started_by: string | null;
      ended_at: string | null;
      ended_by: string | null;
      completed_at: string | null;
      completed_by: string | null;
      verification_status?: string | null;
      verified_by?: string | null;
      verification_note?: string | null;
      work_date?: string | null;
      note?: string | null;
      evidence_tour_id?: string | null;
      na?: boolean;
    }>;
    const userIds = [...new Set(stepRows.flatMap((s) => [s.started_by, s.ended_by ?? s.completed_by, s.verified_by ?? null]).filter(Boolean))] as string[];
    const scans: ChecklistScan[] = ((scanRows ?? []) as Array<{ id: string; name: string; capture_date: string | null; created_at: string; matterport_url: string; archived_at?: string | null }>)
      .filter((t) => !t.archived_at)
      .map((t) => ({ id: t.id, name: t.name, date: (t.capture_date ?? t.created_at)?.slice(0, 10) ?? null, url: t.matterport_url }))
      .sort((a, b) => (b.date ?? "").localeCompare(a.date ?? ""));
    const evidenceIds = [...new Set(stepRows.map((s) => s.evidence_tour_id).filter(Boolean))] as string[];
    const missingEvidence = evidenceIds.filter((id) => !scans.some((sc2) => sc2.id === id));
    const [{ data: users }, photosRes, { data: extraScans }] = await Promise.all([
      userIds.length ? admin.from("users").select("id, full_name").in("id", userIds) : Promise.resolve({ data: [] }),
      stepRows.length
        ? admin.from("step_photos" as never).select("step_id, kind").in("step_id", stepRows.map((s) => s.id))
        : Promise.resolve({ data: [], error: null }),
      missingEvidence.length
        ? admin.from("project_tours").select("id, name, matterport_url").in("id", missingEvidence)
        : Promise.resolve({ data: [] as { id: string; name: string; matterport_url: string }[] }),
    ]);
    const scanById = new Map<string, { id: string; name: string; url: string }>([
      ...scans.map((x) => [x.id, { id: x.id, name: x.name, url: x.url }] as const),
      ...((extraScans ?? []) as { id: string; name: string; matterport_url: string }[]).map((x) => [x.id, { id: x.id, name: x.name, url: x.matterport_url }] as const),
    ]);
    const name = new Map(((users ?? []) as { id: string; full_name: string | null }[]).map((u) => [u.id, u.full_name]));
    const photoCount = new Map<string, { start: number; end: number }>();
    for (const p of ((photosRes as { data: unknown }).data ?? []) as Array<{ step_id: string; kind: string }>) {
      const c = photoCount.get(p.step_id) ?? { start: 0, end: 0 };
      if (p.kind === "start") c.start += 1;
      else c.end += 1;
      photoCount.set(p.step_id, c);
    }

    const phases = new Map<string, ChecklistPhase & { order: number }>();
    for (const prog of progRows) {
      const own = stepRows
        .filter((s) => s.progression_id === prog.id)
        .map((s) => ({ s, t: tplById.get(s.template_step_id) }))
        .filter((x): x is { s: (typeof stepRows)[number]; t: NonNullable<ReturnType<typeof tplById.get>> } => Boolean(x.t && !x.t.hidden_at))
        .sort((a, b) => a.t.step_number - b.t.step_number);
      for (const { s, t } of own) {
        const key = `${prog.track}:${t.phase_number}`;
        if (prog.track === "external" && !facadePhase && FACADE_PHASE_STAGES.includes(t.phase_stage ?? "")) facadePhase = { key, name: t.phase_name };
        const plan = phasePlans.get(`${prog.id}:${t.phase_number}`);
        const phase = phases.get(key) ?? {
          key,
          name: t.phase_name,
          weight: Number(t.phase_weight ?? 0),
          percent: null,
          steps: [],
          progressionId: prog.id,
          phaseNumber: t.phase_number,
          plannedStart: plan?.planned_start ?? null,
          plannedEnd: plan?.planned_end ?? null,
          plannedPercent: plannedPercent(today, plan?.planned_start ?? null, plan?.planned_end ?? null),
          order: (prog.track === "pre_slab" ? 0 : 1000) + t.phase_number,
        };
        phase.steps.push({
          id: s.id,
          title: t.title,
          status: (s.status as ChecklistStep["status"]) ?? "pending",
          na: Boolean(s.na),
          photoExpected: Boolean(t.photo_expected),
          startedAt: s.started_at,
          startedBy: s.started_by ? (name.get(s.started_by) ?? null) : null,
          endedAt: s.ended_at ?? s.completed_at,
          endedBy: (s.ended_by ?? s.completed_by) ? (name.get((s.ended_by ?? s.completed_by)!) ?? null) : null,
          photos: photoCount.get(s.id) ?? { start: 0, end: 0 },
          verification: (s.verification_status as ChecklistStep["verification"]) ?? null,
          verifiedBy: s.verified_by ? (name.get(s.verified_by) ?? null) : null,
          verificationNote: s.verification_note ?? null,
          workDate: s.work_date ?? null,
          note: s.note ?? null,
          evidence: s.evidence_tour_id ? (scanById.get(s.evidence_tour_id) ?? null) : null,
          faces: prog.track === "external_floor" ? stepFaces(facesOf.get(s.id) ?? [], s.status === "completed") : null,
        });
        phases.set(key, phase);
      }
    }
    const ordered = [...phases.values()].sort((a, b) => a.order - b.order);
    let wSum = 0;
    let vSum = 0;
    const gridPhaseKey = (facadePhase as { key: string } | null)?.key ?? null;
    for (const ph of ordered) {
      const applicable = ph.steps.filter((s) => !s.na);
      if (ph.key === gridPhaseKey && facadeValue != null) {
        ph.percent = facadeValue;
        if (ph.weight > 0) {
          wSum += ph.weight;
          vSum += ph.weight * ph.percent;
        }
        continue;
      }
      if (applicable.length === 0) continue;
      const credit = applicable.reduce(
        (sum, st) =>
          sum +
          stepCredit(
            { status: st.status, doneDate: null, verified: st.verification === "verified", na: false, faces: st.faces ? faceCredit(facesOf.get(st.id) ?? []) : null },
            null,
            false
          ),
        0
      );
      ph.percent = (credit / applicable.length) * 100;
      if (ph.weight > 0) {
        wSum += ph.weight;
        vSum += ph.weight * ph.percent;
      }
    }
    const all = ordered.flatMap((p) => p.steps).filter((s) => !s.na);
    const next = all.find((s) => s.status === "in_progress") ?? all.find((s) => s.status === "pending") ?? null;
    return {
      ok: true,
      data: {
        title: "",
        percent: wSum > 0 ? vSum / wSum : 0,
        lists: progRows.map((p) => {
          const own = ordered.filter((ph) => ph.key.startsWith(`${p.track}:`));
          let w = 0;
          let v = 0;
          for (const ph of own) {
            if (ph.percent == null || ph.weight <= 0) continue;
            w += ph.weight;
            v += ph.weight * ph.percent;
          }
          return {
            progressionId: p.id,
            templateId: p.template_id,
            name: tplName.get(p.template_id) ?? p.track,
            track: p.track,
            percent: w > 0 ? v / w : null,
            plannedStart: p.planned_start_date,
            plannedEnd: p.planned_end_date,
            plannedPercent: plannedPercent(today, p.planned_start_date, p.planned_end_date),
          };
        }),
        scans,
        phases: ordered.map(({ order: _o, ...p }) => p),
        nextStepId: next?.id ?? null,
        facade,
      },
    };
  } catch (err) {
    return fail("read", err, "Could not load the checklist.");
  }
}

/** Every floor's outside layers, face by face, for one building (065); null before the migration. */
async function facadeOverview(
  admin: ReturnType<typeof createServiceRoleClient>,
  projectId: string,
  buildingId: string,
  floors: { id: string; name: string }[],
  progs: Array<{ id: string; floor_id: string; template_id: string }>
): Promise<ChecklistFacade | null> {
  if (progs.length === 0) return null;
  const templateIds = [...new Set(progs.map((p) => p.template_id))];
  const [{ data: stepRows }, { data: tplRows }, { data: faceRows }, { data: tplNames }] = await Promise.all([
    admin.from("project_progression_steps").select("*").in("progression_id", progs.map((p) => p.id)),
    admin.from("progression_template_steps").select("*").in("template_id", templateIds),
    admin.from("progression_step_faces" as never).select("step_id, face, state, done_date").eq("project_id", projectId),
    admin.from("progression_templates").select("id, name").in("id", templateIds),
  ]);
  const tpl = new Map(
    ((tplRows ?? []) as unknown as Array<{ id: string; phase_number: number; phase_name: string; phase_weight: number | null; hidden_at: string | null }>).map((t) => [t.id, t])
  );
  const facesOf = new Map<string, FaceRow[]>();
  for (const f of (faceRows ?? []) as FaceRow[]) facesOf.set(f.step_id, [...(facesOf.get(f.step_id) ?? []), f]);
  const floorOf = new Map(progs.map((p) => [p.id, p.floor_id]));
  const layers = new Map<number, string>();
  const cells: ChecklistFacade["cells"] = {};
  const stepIds: ChecklistFacade["steps"] = {};
  const info: ChecklistFacade["info"] = {};
  const parts = new Map<string, { w: number; v: number }>();
  for (const st of (stepRows ?? []) as unknown as Array<{ id: string; progression_id: string; template_step_id: string; status: string; na: boolean | null; verification_status: string | null }>) {
    const t = tpl.get(st.template_step_id);
    const floorId = floorOf.get(st.progression_id);
    if (!t || t.hidden_at || !floorId) continue;
    if (!layers.has(t.phase_number)) layers.set(t.phase_number, t.phase_name);
    const key = `${floorId}:${t.phase_number}`;
    const rows = facesOf.get(st.id) ?? [];
    cells[key] = st.na ? { front: "na", rear: "na", left: "na", right: "na" } : stepFaces(rows, st.status === "completed");
    stepIds[key] = st.id;
    info[key] = {
      done: st.status === "completed",
      verification: st.verification_status === "verified" || st.verification_status === "rejected" ? st.verification_status : null,
    };
    if (st.na) continue;
    const credit = stepCredit(
      { status: st.status as "pending" | "in_progress" | "completed", doneDate: null, verified: st.verification_status === "verified", na: false, faces: faceCredit(rows) },
      null,
      false
    );
    const w = Number(t.phase_weight ?? 0);
    const p = parts.get(floorId) ?? { w: 0, v: 0 };
    p.w += w;
    p.v += w * credit * 100;
    parts.set(floorId, p);
  }
  const withLists = new Set(progs.map((p) => p.floor_id));
  return {
    buildingId,
    layers: [...layers].sort((a, b) => a[0] - b[0]).map(([number, name]) => ({ number, name })),
    floors: floors
      .filter((f) => withLists.has(f.id))
      .map((f) => {
        const p = parts.get(f.id);
        return { id: f.id, name: f.name, percent: p && p.w > 0 ? p.v / p.w : 0 };
      }),
    cells,
    steps: stepIds,
    info,
    templates: ((tplNames ?? []) as { id: string; name: string }[]).map((t) => ({ templateId: t.id, name: t.name })),
  };
}

// ----------------------------------------------------------------- write

async function stepContext(projectId: string, stepId: string) {
  const admin = createServiceRoleClient();
  const { data } = await admin
    .from("project_progression_steps")
    .select("*, progression:project_progressions!inner(id, project_id, floor_id, building_id, track, deleted_at), template_step:progression_template_steps(title)")
    .eq("id", stepId)
    .maybeSingle();
  const row = data as unknown as {
    id: string;
    status: string;
    na?: boolean;
    progression: { id: string; project_id: string; floor_id: string | null; building_id: string | null; track: string; deleted_at: string | null };
    template_step: { title: string } | null;
  } | null;
  if (!row || row.progression.project_id !== projectId || row.progression.deleted_at) return null;
  let where = "Site works";
  if (row.progression.floor_id) {
    const { data: f } = await admin.from("floors").select("name, building:buildings(name)").eq("id", row.progression.floor_id).maybeSingle();
    const fl = f as unknown as { name: string; building: { name: string } | null } | null;
    where = `${fl?.building?.name ?? "Building"} · ${fl?.name ?? "Floor"}${row.progression.track === "external_floor" ? " · Outside" : ""}`;
  } else if (row.progression.building_id) {
    const { data: b } = await admin.from("buildings").select("name").eq("id", row.progression.building_id).maybeSingle();
    where = `${(b as { name?: string } | null)?.name ?? "Building"} · Outside`;
  }
  return { row, where, title: row.template_step?.title ?? "Step" };
}

const actionSchema = z.object({ projectId: uuid, stepId: uuid, action: z.enum(["start", "done", "undo"]) }).strict();

/** Start → Done (and Undo one stage back). */
export async function checklistStepAction(input: unknown): Promise<Result<{ status: ChecklistStep["status"] }>> {
  const parsed = validate(actionSchema, input);
  if (!parsed.success) return { ok: false, error: parsed.error };
  const { projectId, stepId, action } = parsed.data;
  try {
    const { actor, role } = await access(projectId);
    if (!canEditProgression(role)) throw new PublicError("You can view progress but not update it.");
    const ctx = await stepContext(projectId, stepId);
    if (!ctx) return { ok: false, error: "Step not found." };
    if (ctx.row.na) return { ok: false, error: "This step is marked N/A here." };
    const admin = createServiceRoleClient();
    const now = new Date().toISOString();
    const today = todayInIndia();
    let patch: Record<string, unknown>;
    let next: ChecklistStep["status"];
    let from: ("pending" | "in_progress" | "completed")[];
    if (action === "start") {
      patch = { status: "in_progress", started_at: now, started_by: actor.userId, work_date: today };
      next = "in_progress";
      from = ["pending"];
    } else if (action === "done") {
      patch = { status: "completed", ended_at: now, ended_by: actor.userId, completed_at: now, completed_by: actor.userId, work_date: today, ...(ctx.row.status === "pending" ? { started_at: now, started_by: actor.userId } : {}) };
      next = "completed";
      from = ["pending", "in_progress"];
    } else {
      next = ctx.row.status === "completed" ? "in_progress" : "pending";
      patch =
        next === "in_progress"
          ? { status: "in_progress", ended_at: null, ended_by: null, completed_at: null, completed_by: null }
          : { status: "pending", started_at: null, started_by: null, work_date: null };
      from = ["in_progress", "completed"];
    }
    const { data: changed, error } = await admin.from("project_progression_steps").update(patch as never).eq("id", stepId).in("status", from).select("id");
    if (error) throw error;
    if (!changed?.length) return { ok: true, data: { status: ctx.row.status as ChecklistStep["status"] } };

    // Per-floor outside steps: Done ticks every open face; Undo back to "not started" clears them.
    if (ctx.row.progression.track === "external_floor") {
      const faces = createServiceRoleClient().from("progression_step_faces" as never);
      if (action === "done") {
        const { data: existing } = await faces.select("face").eq("step_id", stepId);
        const have = new Set(((existing ?? []) as { face: string }[]).map((f) => f.face));
        const rows = FACES.filter((f) => !have.has(f)).map((face) => ({
          step_id: stepId,
          project_id: projectId,
          face,
          state: "done",
          done_date: today,
          updated_by: actor.userId,
          updated_at: now,
        }));
        if (rows.length) await faces.insert(rows as never);
      } else if (action === "undo" && next === "pending") {
        await faces.delete().eq("step_id", stepId).eq("state", "done");
      }
    }

    await admin.from("project_progression_logs").insert({
      progression_id: ctx.row.progression.id,
      step_id: stepId,
      action: action === "start" ? "started" : action === "done" ? "ended" : "reset",
      work_date: today,
      actor_id: actor.userId,
      note: null,
    });
    if (action !== "undo") {
      const { data: me } = await admin.from("users").select("full_name").eq("id", actor.userId).maybeSingle();
      await notifyProjectTeam({
        projectId,
        event: action === "start" ? "step_started" : "step_ended",
        actorId: actor.userId,
        title: `${ctx.where}: ${action === "start" ? "started" : "done"}`,
        message: `"${ctx.title}" ${action === "start" ? "started" : "marked done"} by ${(me?.full_name as string | null) ?? "a team member"}.`,
        link: `/dashboard/projects/${projectId}?tab=progression`,
        dedupeKey: `${stepId}:${action}`,
      });
    }
    return { ok: true, data: { status: next } };
  } catch (err) {
    return fail("action", err, "Could not update the step.");
  }
}

const naSchema = z.object({ projectId: uuid, stepId: uuid, na: z.boolean() }).strict();

/** Mark a step N/A on this floor / building (left out of the %). */
export async function setChecklistStepNa(input: unknown): Promise<Result<{ na: boolean }>> {
  const parsed = validate(naSchema, input);
  if (!parsed.success) return { ok: false, error: parsed.error };
  try {
    const { role } = await access(parsed.data.projectId);
    if (!canEditProgression(role)) throw new PublicError("You can view progress but not update it.");
    const ctx = await stepContext(parsed.data.projectId, parsed.data.stepId);
    if (!ctx) return { ok: false, error: "Step not found." };
    const { error } = await createServiceRoleClient()
      .from("project_progression_steps")
      .update({ na: parsed.data.na } as never)
      .eq("id", parsed.data.stepId);
    if (error) throw error;
    return { ok: true, data: { na: parsed.data.na } };
  } catch (err) {
    return fail("na", err, "Could not change the step.");
  }
}

// ---------------------------------------------------------------- photos

const photoKind = z.enum(["start", "end", "other"]);
const uploadSchema = z.object({ projectId: uuid, stepId: uuid, kind: photoKind }).strict();

export async function createStepPhotoUpload(input: unknown): Promise<Result<{ path: string; token: string }>> {
  const parsed = validate(uploadSchema, input);
  if (!parsed.success) return { ok: false, error: parsed.error };
  try {
    const { role } = await access(parsed.data.projectId);
    if (!canEditProgression(role)) throw new PublicError("You can view progress but not add photos.");
    if (!(await stepContext(parsed.data.projectId, parsed.data.stepId))) return { ok: false, error: "Step not found." };
    const path = `${parsed.data.projectId}/progress/${parsed.data.stepId}/${parsed.data.kind}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.jpg`;
    const { data, error } = await createServiceRoleClient().storage.from(STORAGE_BUCKETS.PROJECT_MEDIA).createSignedUploadUrl(path);
    if (error || !data) throw error ?? new Error("No upload URL");
    return { ok: true, data: { path: data.path, token: data.token } };
  } catch (err) {
    return fail("photoUpload", err, "Could not start the photo upload.");
  }
}

const saveSchema = uploadSchema.extend({ path: z.string().min(10).max(400), width: z.number().int().positive().max(20000).optional(), height: z.number().int().positive().max(20000).optional() }).strict();

export async function saveStepPhoto(input: unknown): Promise<Result<{ id: string }>> {
  const parsed = validate(saveSchema, input);
  if (!parsed.success) return { ok: false, error: parsed.error };
  const d = parsed.data;
  try {
    const { actor, role } = await access(d.projectId);
    if (!canEditProgression(role)) throw new PublicError("You can view progress but not add photos.");
    if (!d.path.startsWith(`${d.projectId}/progress/${d.stepId}/`)) return { ok: false, error: "Invalid photo." };
    const { data, error } = await createServiceRoleClient()
      .from("step_photos" as never)
      .insert({ step_id: d.stepId, project_id: d.projectId, kind: d.kind, path: d.path, width: d.width ?? null, height: d.height ?? null, uploaded_by: actor.userId } as never)
      .select("id")
      .single();
    if (error) {
      if (/step_photos/.test(error.message ?? "")) return { ok: false, error: "Photos need database migration 058. Ask BuildView to run it." };
      throw error;
    }
    return { ok: true, data: { id: (data as { id: string }).id } };
  } catch (err) {
    return fail("photoSave", err, "Could not save the photo.");
  }
}

export type StepPhoto = { id: string; kind: "start" | "end" | "other"; url: string; createdAt: string; by: string | null };

export async function getStepPhotos(input: { projectId: string; stepId: string }): Promise<Result<StepPhoto[]>> {
  if (!validate(uuid, input?.projectId).success || !validate(uuid, input?.stepId).success) return { ok: false, error: "Invalid step." };
  try {
    await access(input.projectId);
    const admin = createServiceRoleClient();
    const { data } = await admin.from("step_photos" as never).select("*").eq("step_id", input.stepId).eq("project_id", input.projectId).order("created_at");
    const rows = (data ?? []) as unknown as Array<{ id: string; kind: StepPhoto["kind"]; path: string; created_at: string; uploaded_by: string | null }>;
    if (rows.length === 0) return { ok: true, data: [] };
    const { data: signed } = await admin.storage.from(STORAGE_BUCKETS.PROJECT_MEDIA).createSignedUrls(rows.map((r) => r.path), 3600);
    const ids = [...new Set(rows.map((r) => r.uploaded_by).filter(Boolean))] as string[];
    const { data: users } = ids.length ? await admin.from("users").select("id, full_name").in("id", ids) : { data: [] };
    const name = new Map(((users ?? []) as { id: string; full_name: string | null }[]).map((u) => [u.id, u.full_name]));
    return {
      ok: true,
      data: rows
        .map((r, i) => ({ id: r.id, kind: r.kind, url: signed?.[i]?.signedUrl ?? "", createdAt: r.created_at, by: r.uploaded_by ? (name.get(r.uploaded_by) ?? null) : null }))
        .filter((p) => p.url),
    };
  } catch (err) {
    return fail("photos", err, "Could not load photos.");
  }
}

// -------------------------------------------------------------- move to v2

/** Move a project to the v2 checklists (staff / Client Admin). Recorded work carries over. */
export async function moveProjectToV2(projectId: string): Promise<Result<{ created: number; switched: number; carried: number }>> {
  try {
    if (!validate(uuid, projectId).success) return { ok: false, error: "Invalid project." };
    const { actor, role } = await access(projectId);
    if (!isBuildViewStaffRole(role) && role !== "client_admin") throw new PublicError("Only BuildView staff or the Client Admin can switch checklists.");
    const { data, error } = await createServiceRoleClient().rpc("reconcile_progression_v2" as never, { p_project: projectId, p_actor: actor.userId } as never);
    if (error) {
      if (/reconcile_progression_v2/.test(error.message ?? "")) throw new PublicError("The new checklists need database migration 057. Run it in Supabase first.");
      throw error;
    }
    const row = (Array.isArray(data) ? data[0] : data) as { created: number; switched: number; carried: number } | undefined;
    await logAuditEvent({ action: "progression.moved_to_v2", entityType: "project", entityId: projectId, projectId, metadata: { created: row?.created ?? 0, switched: row?.switched ?? 0, carried: row?.carried ?? 0 } }).catch(() => undefined);
    return { ok: true, data: { created: Number(row?.created ?? 0), switched: Number(row?.switched ?? 0), carried: Number(row?.carried ?? 0) } };
  } catch (err) {
    return fail("moveV2", err, "Could not switch to the new checklists.");
  }
}

// ---------------------------------------------------------- step details

const detailsSchema = z
  .object({
    projectId: uuid,
    stepId: uuid,
    note: z.string().trim().max(1000).nullable().optional(),
    workDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  })
  .strict();

/** Note and the day the work was done (editors). */
export async function updateChecklistStep(input: unknown): Promise<Result<{ ok: true }>> {
  const parsed = validate(detailsSchema, input);
  if (!parsed.success) return { ok: false, error: parsed.error };
  const d = parsed.data;
  try {
    const { role } = await access(d.projectId);
    if (!canEditProgression(role)) throw new PublicError("You can view progress but not update it.");
    if (!(await stepContext(d.projectId, d.stepId))) return { ok: false, error: "Step not found." };
    if (d.workDate && d.workDate > todayInIndia()) return { ok: false, error: "The date can't be in the future." };
    const patch: Record<string, unknown> = {};
    if (d.note !== undefined) patch.note = d.note || null;
    if (d.workDate !== undefined) patch.work_date = d.workDate;
    if (Object.keys(patch).length === 0) return { ok: true, data: { ok: true } };
    const { error } = await createServiceRoleClient().from("project_progression_steps").update(patch as never).eq("id", d.stepId);
    if (error) throw error;
    return { ok: true, data: { ok: true } };
  } catch (err) {
    return fail("details", err, "Could not save the change.");
  }
}

const verifySchema = z.object({ projectId: uuid, stepId: uuid, decision: z.enum(["verified", "rejected"]), note: z.string().trim().max(500).nullable().optional() }).strict();

/** Verify or reject a done step (staff / Client Admin). The person who did it is told. */
export async function verifyChecklistStep(input: unknown): Promise<Result<{ ok: true }>> {
  const parsed = validate(verifySchema, input);
  if (!parsed.success) return { ok: false, error: parsed.error };
  const d = parsed.data;
  try {
    const { actor, role } = await access(d.projectId);
    if (!canVerifyProgression(role)) throw new PublicError("Only BuildView staff or the Client Admin can verify.");
    const ctx = await stepContext(d.projectId, d.stepId);
    if (!ctx) return { ok: false, error: "Step not found." };
    if (ctx.row.status !== "completed") return { ok: false, error: "Only done steps can be verified." };
    if (d.decision === "rejected" && !d.note) return { ok: false, error: "Say what needs fixing." };
    const admin = createServiceRoleClient();
    const { error } = await admin
      .from("project_progression_steps")
      .update({ verification_status: d.decision, verified_by: actor.userId, verified_at: new Date().toISOString(), verification_note: d.note ?? null } as never)
      .eq("id", d.stepId);
    if (error) throw error;
    await admin.from("project_progression_logs").insert({
      progression_id: ctx.row.progression.id,
      step_id: d.stepId,
      action: d.decision,
      work_date: todayInIndia(),
      actor_id: actor.userId,
      note: d.note ?? null,
    } as never);
    const { data: row } = await admin.from("project_progression_steps").select("ended_by, completed_by").eq("id", d.stepId).maybeSingle();
    const doneBy = (row?.ended_by ?? row?.completed_by) as string | null | undefined;
    if (doneBy) {
      await notifyProjectTeam({
        projectId: d.projectId,
        event: "step_reviewed",
        actorId: actor.userId,
        recipients: [doneBy],
        title: `${ctx.where}: step ${d.decision}`,
        message: `"${ctx.title}" was ${d.decision}${d.note ? `: ${d.note}` : "."}`,
        link: `/dashboard/projects/${d.projectId}?tab=progression`,
      });
    }
    return { ok: true, data: { ok: true } };
  } catch (err) {
    return fail("verify", err, "Could not save the review.");
  }
}

const evidenceSchema = z.object({ projectId: uuid, stepId: uuid, tourId: uuid.nullable() }).strict();

/** Link (or clear) a 360 scan of the same floor / building / site as evidence. */
export async function setChecklistEvidence(input: unknown): Promise<Result<{ ok: true }>> {
  const parsed = validate(evidenceSchema, input);
  if (!parsed.success) return { ok: false, error: parsed.error };
  const d = parsed.data;
  try {
    const { role } = await access(d.projectId);
    if (!canEditProgression(role)) throw new PublicError("You can view progress but not update it.");
    const ctx = await stepContext(d.projectId, d.stepId);
    if (!ctx) return { ok: false, error: "Step not found." };
    const admin = createServiceRoleClient();
    if (d.tourId) {
      const { data: tour } = await admin.from("project_tours").select("id, floor_id, building_id, project_id").eq("id", d.tourId).is("deleted_at", null).maybeSingle();
      const t = tour as { floor_id: string | null; building_id: string | null; project_id: string } | null;
      const prog = ctx.row.progression;
      const sameScope =
        t &&
        t.project_id === d.projectId &&
        (prog.floor_id ? t.floor_id === prog.floor_id : prog.building_id ? t.building_id === prog.building_id && !t.floor_id : !t.floor_id && !t.building_id);
      if (!sameScope) return { ok: false, error: "Pick a scan of this floor / building." };
    }
    const { error } = await admin.from("project_progression_steps").update({ evidence_tour_id: d.tourId } as never).eq("id", d.stepId);
    if (error) throw error;
    return { ok: true, data: { ok: true } };
  } catch (err) {
    return fail("evidence", err, "Could not link the scan.");
  }
}

const scheduleSchema = z
  .object({
    projectId: uuid,
    progressionId: uuid,
    start: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
    end: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
  })
  .strict()
  .refine((v) => !v.start || !v.end || v.end >= v.start, "The end date must be after the start.");

/** Planned start / end of one list (Structure, Finishing, Outside or Site). */
export async function setChecklistSchedule(input: unknown): Promise<Result<{ ok: true }>> {
  const parsed = validate(scheduleSchema, input);
  if (!parsed.success) return { ok: false, error: parsed.error };
  const d = parsed.data;
  try {
    const { actor, role } = await access(d.projectId);
    if (!canEditProgression(role)) throw new PublicError("You can view progress but not plan it.");
    const { error } = await createServiceRoleClient()
      .from("project_progressions")
      .update({ planned_start_date: d.start, planned_end_date: d.end, updated_by: actor.userId } as never)
      .eq("id", d.progressionId)
      .eq("project_id", d.projectId);
    if (error) throw error;
    return { ok: true, data: { ok: true } };
  } catch (err) {
    return fail("schedule", err, "Could not save the dates.");
  }
}

const phaseScheduleSchema = z
  .object({
    projectId: uuid,
    progressionId: uuid,
    phaseNumber: z.number().int().min(0).max(10_000),
    start: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
    end: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
  })
  .strict()
  .refine((v) => !v.start || !v.end || v.end >= v.start, "The finish date must be after the start.");

/** Planned start / finish of one phase in a checklist. Both empty clears it. */
export async function setPhaseSchedule(input: unknown): Promise<Result<{ ok: true }>> {
  const parsed = validate(phaseScheduleSchema, input);
  if (!parsed.success) return { ok: false, error: parsed.error };
  const d = parsed.data;
  try {
    const { actor, role } = await access(d.projectId);
    if (!canEditProgression(role)) throw new PublicError("You can view progress but not plan it.");
    const admin = createServiceRoleClient();
    const { data: prog } = await admin.from("project_progressions").select("id").eq("id", d.progressionId).eq("project_id", d.projectId).maybeSingle();
    if (!prog) throw new PublicError("Checklist not found.");
    const table = admin.from("progression_phase_schedules" as never);
    const { error } =
      !d.start && !d.end
        ? await table.delete().eq("progression_id", d.progressionId).eq("phase_number", d.phaseNumber)
        : await table.upsert(
            {
              progression_id: d.progressionId,
              phase_number: d.phaseNumber,
              planned_start: d.start,
              planned_end: d.end,
              updated_by: actor.userId,
              updated_at: new Date().toISOString(),
            } as never,
            { onConflict: "progression_id,phase_number" }
          );
    if (error) {
      if (/progression_phase_schedules/.test(error.message ?? "")) throw new PublicError("Phase dates need database migration 061. Run it in Supabase first.");
      throw error;
    }
    // The checklist's own dates follow its phases: first start to last finish.
    const { data: all } = await admin
      .from("progression_phase_schedules" as never)
      .select("planned_start, planned_end")
      .eq("progression_id", d.progressionId);
    const rows = (all ?? []) as { planned_start: string | null; planned_end: string | null }[];
    const starts = rows.map((x) => x.planned_start).filter((x): x is string => Boolean(x)).sort();
    const ends = rows.map((x) => x.planned_end).filter((x): x is string => Boolean(x)).sort();
    await admin
      .from("project_progressions")
      .update({ planned_start_date: starts[0] ?? null, planned_end_date: ends.at(-1) ?? null, updated_by: actor.userId } as never)
      .eq("id", d.progressionId);
    return { ok: true, data: { ok: true } };
  } catch (err) {
    return fail("phaseSchedule", err, "Could not save the dates.");
  }
}

const facadeCellSchema = z
  .object({
    projectId: uuid,
    buildingId: uuid,
    floorId: uuid,
    elevation: z.enum(FACADE_ELEVATIONS),
    stage: z.enum(["not_started", "base_coat", "final_coat", "cured", "na"]),
  })
  .strict();

/** Set one façade cell (elevation × floor). Not started clears it. */
export async function setFacadeCell(input: unknown): Promise<Result<{ ok: true }>> {
  const parsed = validate(facadeCellSchema, input);
  if (!parsed.success) return { ok: false, error: parsed.error };
  const d = parsed.data;
  try {
    const { actor, role } = await access(d.projectId);
    if (!canEditProgression(role)) throw new PublicError("You can view progress but not update it.");
    const admin = createServiceRoleClient();
    const [{ data: building }, { data: floor }] = await Promise.all([
      admin.from("buildings").select("id").eq("id", d.buildingId).eq("project_id", d.projectId).maybeSingle(),
      admin.from("floors").select("id").eq("id", d.floorId).eq("building_id", d.buildingId).maybeSingle(),
    ]);
    if (!building || !floor) throw new PublicError("Floor not found in this building.");
    const table = admin.from("facade_cells" as never);
    const { error } =
      d.stage === "not_started"
        ? await table.delete().eq("floor_id", d.floorId).eq("elevation", d.elevation)
        : await table.upsert(
            {
              project_id: d.projectId,
              building_id: d.buildingId,
              floor_id: d.floorId,
              elevation: d.elevation,
              stage: d.stage,
              updated_by: actor.userId,
              updated_at: new Date().toISOString(),
            } as never,
            { onConflict: "floor_id,elevation" }
          );
    if (error) {
      if (/facade_cells/.test(error.message ?? "")) throw new PublicError("The façade grid needs database migration 062. Run it in Supabase first.");
      throw error;
    }
    return { ok: true, data: { ok: true } };
  } catch (err) {
    return fail("facade", err, "Could not save the façade.");
  }
}

// ------------------------------------------------------------------ faces (065)

const faceSchema = z.enum(FACES);

/**
 * After faces change: a step with every applicable face done is Done; one
 * with some is In progress; Done with a face cleared goes back to In progress.
 * Logs the change like Start / Done, so the timeline shows it.
 */
async function syncFacedSteps(projectId: string, stepIds: string[], actorId: string) {
  if (stepIds.length === 0) return { started: 0, done: 0 };
  const admin = createServiceRoleClient();
  const [{ data: steps }, { data: faceRows }] = await Promise.all([
    admin.from("project_progression_steps").select("*").in("id", stepIds),
    admin.from("progression_step_faces" as never).select("step_id, face, state, done_date").in("step_id", stepIds),
  ]);
  const facesOf = new Map<string, FaceRow[]>();
  for (const f of (faceRows ?? []) as FaceRow[]) facesOf.set(f.step_id, [...(facesOf.get(f.step_id) ?? []), f]);
  const now = new Date().toISOString();
  const today = todayInIndia();
  let started = 0;
  let done = 0;
  for (const st of (steps ?? []) as unknown as Array<{ id: string; progression_id: string; status: string; na: boolean | null }>) {
    if (st.na) continue;
    const rows = facesOf.get(st.id) ?? [];
    const { applicable, doneDates } = faceCredit(rows);
    const count = doneDates.length;
    let patch: Record<string, unknown> | null = null;
    let log: "started" | "ended" | "reset" | null = null;
    if (applicable > 0 && count >= applicable && st.status !== "completed") {
      patch = { status: "completed", ended_at: now, ended_by: actorId, completed_at: now, completed_by: actorId, work_date: today, ...(st.status === "pending" ? { started_at: now, started_by: actorId } : {}) };
      log = "ended";
      done += 1;
    } else if (count > 0 && count < applicable && st.status === "pending") {
      patch = { status: "in_progress", started_at: now, started_by: actorId, work_date: today };
      log = "started";
      started += 1;
    } else if (count < applicable && st.status === "completed") {
      patch = { status: "in_progress", ended_at: null, ended_by: null, completed_at: null, completed_by: null, verification_status: null, verified_by: null, verified_at: null };
      log = "reset";
    } else if (count === 0 && st.status === "in_progress" && rows.length === 0) {
      patch = { status: "pending", started_at: null, started_by: null, work_date: null };
      log = "reset";
    }
    if (!patch || !log) continue;
    await admin.from("project_progression_steps").update(patch as never).eq("id", st.id);
    await admin.from("project_progression_logs").insert({ progression_id: st.progression_id, step_id: st.id, action: log, work_date: today, actor_id: actorId, note: null });
  }
  return { started, done };
}

/** Faces need migration 065. */
const facesMissing = (message?: string) => /progression_step_faces/.test(message ?? "");

const setFaceSchema = z.object({ projectId: uuid, stepId: uuid, face: faceSchema, state: z.enum(["done", "na", "clear"]) }).strict();

/** Tick one face of a per-floor outside step: done, not on this floor (N/A), or clear. */
export async function setStepFace(input: unknown): Promise<Result<{ status: ChecklistStep["status"] }>> {
  const parsed = validate(setFaceSchema, input);
  if (!parsed.success) return { ok: false, error: parsed.error };
  const d = parsed.data;
  try {
    const { actor, role } = await access(d.projectId);
    if (!canEditProgression(role)) throw new PublicError("You can view progress but not update it.");
    const ctx = await stepContext(d.projectId, d.stepId);
    if (!ctx || ctx.row.progression.track !== "external_floor") return { ok: false, error: "Step not found." };
    if (ctx.row.na) return { ok: false, error: "This step is marked N/A here." };
    const admin = createServiceRoleClient();
    const table = admin.from("progression_step_faces" as never);
    const { error } =
      d.state === "clear"
        ? await table.delete().eq("step_id", d.stepId).eq("face", d.face)
        : await table.upsert(
            {
              step_id: d.stepId,
              project_id: d.projectId,
              face: d.face,
              state: d.state,
              done_date: d.state === "done" ? todayInIndia() : null,
              updated_by: actor.userId,
              updated_at: new Date().toISOString(),
            } as never,
            { onConflict: "step_id,face" }
          );
    if (error) {
      if (facesMissing(error.message)) throw new PublicError("Faces need database migration 065. Run it in Supabase first.");
      throw error;
    }
    await syncFacedSteps(d.projectId, [d.stepId], actor.userId);
    const { data: after } = await admin.from("project_progression_steps").select("status").eq("id", d.stepId).maybeSingle();
    return { ok: true, data: { status: ((after as { status?: string } | null)?.status ?? "pending") as ChecklistStep["status"] } };
  } catch (err) {
    return fail("face", err, "Could not save the face.");
  }
}

const bulkFacesSchema = z
  .object({
    projectId: uuid,
    buildingId: uuid,
    layer: z.number().int().min(1).max(50),
    faces: z.array(faceSchema).min(1).max(4),
    floorIds: z.array(uuid).min(1).max(300),
    state: z.enum(["done", "clear"]),
  })
  .strict();

/** One layer, chosen faces, many floors at once — a gondola drop. */
export async function setFacesBulk(input: unknown): Promise<Result<{ floors: number; done: number }>> {
  const parsed = validate(bulkFacesSchema, input);
  if (!parsed.success) return { ok: false, error: parsed.error };
  const d = parsed.data;
  try {
    const { actor, role } = await access(d.projectId);
    if (!canEditProgression(role)) throw new PublicError("You can view progress but not update it.");
    const admin = createServiceRoleClient();
    const { data: progs } = await admin
      .from("project_progressions")
      .select("id, floor_id, template_id")
      .eq("project_id", d.projectId)
      .eq("building_id", d.buildingId)
      .eq("track", "external_floor" as never)
      .is("deleted_at", null)
      .in("floor_id", d.floorIds);
    const progRows = (progs ?? []) as Array<{ id: string; floor_id: string; template_id: string }>;
    if (progRows.length === 0) return { ok: false, error: "No outside checklist on those floors." };
    const [{ data: stepRows }, { data: tplRows }] = await Promise.all([
      admin.from("project_progression_steps").select("*").in("progression_id", progRows.map((p) => p.id)),
      admin.from("progression_template_steps").select("*").in("template_id", [...new Set(progRows.map((p) => p.template_id))]),
    ]);
    const layerSteps = new Set(
      ((tplRows ?? []) as unknown as Array<{ id: string; phase_number: number; hidden_at: string | null }>).filter((t) => t.phase_number === d.layer && !t.hidden_at).map((t) => t.id)
    );
    const steps = ((stepRows ?? []) as unknown as Array<{ id: string; template_step_id: string; na: boolean | null }>).filter((x) => layerSteps.has(x.template_step_id) && !x.na);
    if (steps.length === 0) return { ok: false, error: "That layer isn't on those floors." };
    const ids = steps.map((x) => x.id);
    const table = admin.from("progression_step_faces" as never);
    let error: { message?: string } | null = null;
    if (d.state === "clear") {
      ({ error } = await table.delete().in("step_id", ids).in("face", d.faces).eq("state", "done"));
    } else {
      // Faces marked N/A on a floor stay N/A.
      const { data: existing, error: readError } = await table.select("step_id, face, state").in("step_id", ids);
      if (readError) error = readError;
      // N/A faces stay N/A; faces already done keep their day.
      const na = new Set(((existing ?? []) as FaceRow[]).map((f) => `${f.step_id}:${f.face}`));
      const now = new Date().toISOString();
      const today = todayInIndia();
      const rows = ids.flatMap((stepId) =>
        d.faces
          .filter((face) => !na.has(`${stepId}:${face}`))
          .map((face) => ({ step_id: stepId, project_id: d.projectId, face, state: "done", done_date: today, updated_by: actor.userId, updated_at: now }))
      );
      if (!error && rows.length) ({ error } = await table.upsert(rows as never, { onConflict: "step_id,face" }));
    }
    if (error) {
      if (facesMissing(error.message)) throw new PublicError("Faces need database migration 065. Run it in Supabase first.");
      throw error;
    }
    const result = await syncFacedSteps(d.projectId, ids, actor.userId);
    if (d.state === "done") {
      const [{ data: b }, { data: me }, { data: tplName }] = await Promise.all([
        admin.from("buildings").select("name").eq("id", d.buildingId).maybeSingle(),
        admin.from("users").select("full_name").eq("id", actor.userId).maybeSingle(),
        admin.from("progression_template_steps").select("phase_name").in("id", [...layerSteps]).limit(1).maybeSingle(),
      ]);
      const faceNames = d.faces.map((f) => f[0].toUpperCase() + f.slice(1)).join(", ");
      await notifyProjectTeam({
        projectId: d.projectId,
        event: "step_ended",
        actorId: actor.userId,
        title: `${(b as { name?: string } | null)?.name ?? "Building"} · Outside: ${(tplName as { phase_name?: string } | null)?.phase_name ?? "work"} done`,
        message: `${faceNames} on ${steps.length} ${steps.length === 1 ? "floor" : "floors"}, by ${(me?.full_name as string | null) ?? "a team member"}.`,
        link: `/dashboard/projects/${d.projectId}?tab=progression`,
        dedupeKey: `faces:${d.buildingId}:${d.layer}:${d.faces.join(",")}:${ids.length}:${todayInIndia()}`,
      });
    }
    return { ok: true, data: { floors: steps.length, done: result.done } };
  } catch (err) {
    return fail("facesBulk", err, "Could not save the faces.");
  }
}
