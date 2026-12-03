import "server-only";
import { createServiceRoleClient } from "@/lib/supabase/admin";
import { fetchAllRows } from "@/lib/supabase/fetch-all";
import { STORAGE_BUCKETS, type TimelineEventWithRelations } from "@/lib/types";

/**
 * Checklist (progression v2) work shown on the project Timeline: one entry
 * per place per day ("Tower 1 · Floor 2: 3 done, 1 started"), with the step
 * photos taken that day. Read from the checklist's own log, so past work
 * shows too. Original (v1) checklists already write Timeline rows and are
 * skipped here. Call only for viewers who may see progression.
 */

export const PROGRESSION_EVENT_PREFIX = "progression:";

/** A Timeline entry built from the checklist, with its counts for summaries. */
export type ProgressionTimelineEvent = TimelineEventWithRelations & {
  checklist: {
    place: string;
    done: number;
    started: number;
    checked: number;
    fixing: number;
    undone: number;
    /** Step titles per kind, for the compact timeline row. */
    steps: { done: string[]; started: string[]; checked: string[]; fixing: string[]; undone: string[] };
  };
};

type LogRow = { progression_id: string; step_id: string; action: string; work_date: string | null; actor_id: string | null; created_at: string };
type ProgRow = { id: string; floor_id: string | null; building_id: string | null; template_id: string; track?: string | null };

const indiaDate = (iso: string) => new Date(iso).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

export async function getProgressionTimeline(projectId: string): Promise<ProgressionTimelineEvent[]> {
  try {
    const admin = createServiceRoleClient();
    const { data: progs } = await admin.from("project_progressions").select("id, floor_id, building_id, template_id, track").eq("project_id", projectId);
    const progRows = (progs ?? []) as ProgRow[];
    if (progRows.length === 0) return [];
    const { data: tpls } = await admin.from("progression_templates").select("*").in("id", [...new Set(progRows.map((p) => p.template_id))]);
    const v2Templates = new Set(((tpls ?? []) as { id: string; version?: number | null }[]).filter((t) => Number(t.version) === 2).map((t) => t.id));
    const v2 = progRows.filter((p) => v2Templates.has(p.template_id));
    if (v2.length === 0) return [];
    const progById = new Map(v2.map((p) => [p.id, p]));

    const { data: logData } = await fetchAllRows((a, b) =>
      admin
        .from("project_progression_logs")
        .select("progression_id, step_id, action, work_date, actor_id, created_at")
        .in("progression_id", v2.map((p) => p.id))
        .order("created_at")
        .range(a, b)
    );
    const logs = (logData ?? []) as LogRow[];
    if (logs.length === 0) return [];

    const stepIds = [...new Set(logs.map((l) => l.step_id))];
    const floorIds = [...new Set(v2.map((p) => p.floor_id).filter(Boolean))] as string[];
    const actorIds = [...new Set(logs.map((l) => l.actor_id).filter(Boolean))] as string[];
    const [stepsRes, floorsRes, buildingsRes, usersRes, photosRes] = await Promise.all([
      fetchAllRows((a, b) => admin.from("project_progression_steps").select("id, template_step:progression_template_steps(title)").in("id", stepIds).order("id").range(a, b)),
      floorIds.length ? admin.from("floors").select("id, name, building_id").in("id", floorIds) : Promise.resolve({ data: [] }),
      admin.from("buildings").select("id, name").eq("project_id", projectId),
      actorIds.length ? admin.from("users").select("id, full_name").in("id", actorIds) : Promise.resolve({ data: [] }),
      admin.from("step_photos" as never).select("id, step_id, path, created_at").eq("project_id", projectId),
    ]);
    const stepTitle = new Map(
      ((stepsRes.data ?? []) as unknown as { id: string; template_step: { title: string } | null }[]).map((s) => [s.id, s.template_step?.title ?? "Step"])
    );
    const floors = new Map(((floorsRes.data ?? []) as { id: string; name: string; building_id: string }[]).map((f) => [f.id, f]));
    const buildings = new Map(((buildingsRes.data ?? []) as { id: string; name: string }[]).map((b) => [b.id, b.name]));
    const userName = new Map(((usersRes.data ?? []) as { id: string; full_name: string | null }[]).map((u) => [u.id, u.full_name ?? "Team member"]));

    const placeOf = (p: ProgRow): { key: string; building: string | null; floor: string | null } => {
      if (p.floor_id) {
        const f = floors.get(p.floor_id);
        const outside = p.track === "external_floor";
        return {
          key: `${outside ? "o" : "f"}:${p.floor_id}`,
          building: f ? (buildings.get(f.building_id) ?? null) : null,
          floor: `${f?.name ?? "Floor"}${outside ? " · Outside" : ""}`,
        };
      }
      if (p.building_id) return { key: `b:${p.building_id}`, building: buildings.get(p.building_id) ?? "Building", floor: "Outside" };
      return { key: "site", building: null, floor: "Site works" };
    };

    // Group: place × day. Per step, the day's last start / done / undo counts.
    type Group = {
      date: string;
      place: ReturnType<typeof placeOf>;
      last: Map<string, string>;
      checked: Map<string, string>;
      actors: Set<string>;
      steps: Set<string>;
      lastAt: string;
    };
    const groups = new Map<string, Group>();
    for (const l of logs) {
      const prog = progById.get(l.progression_id);
      if (!prog) continue;
      const place = placeOf(prog);
      const date = l.work_date ?? indiaDate(l.created_at);
      const key = `${date}|${place.key}`;
      const g = groups.get(key) ?? { date, place, last: new Map(), checked: new Map(), actors: new Set(), steps: new Set(), lastAt: l.created_at };
      if (l.action === "verified" || l.action === "rejected") g.checked.set(l.step_id, l.action);
      else g.last.set(l.step_id, l.action);
      if (l.actor_id) g.actors.add(userName.get(l.actor_id) ?? "Team member");
      g.steps.add(l.step_id);
      if (l.created_at > g.lastAt) g.lastAt = l.created_at;
      groups.set(key, g);
    }

    const photoRows = (((photosRes as { data: unknown }).data ?? []) as { id: string; step_id: string; path: string; created_at: string }[]).filter((p) => stepIds.includes(p.step_id));
    const signed = photoRows.length
      ? (await admin.storage.from(STORAGE_BUCKETS.PROJECT_MEDIA).createSignedUrls(photoRows.map((p) => p.path), 6 * 3600)).data ?? []
      : [];
    const photoUrl = new Map(photoRows.map((p, i) => [p.id, signed[i]?.signedUrl ?? ""]));

    const list = (ids: string[]) => ids.map((id) => stepTitle.get(id) ?? "Step");
    const titles = (ids: string[]) => list(ids).join("; ");
    const out: ProgressionTimelineEvent[] = [];
    for (const [key, g] of groups) {
      const done = [...g.last].filter(([, a]) => a === "ended").map(([id]) => id);
      const started = [...g.last].filter(([, a]) => a === "started").map(([id]) => id);
      const undone = [...g.last].filter(([, a]) => a === "reset").map(([id]) => id);
      const checked = [...g.checked].filter(([, a]) => a === "verified").map(([id]) => id);
      const fix = [...g.checked].filter(([, a]) => a === "rejected").map(([id]) => id);
      const summary = [
        done.length ? `${done.length} done` : "",
        started.length ? `${started.length} started` : "",
        checked.length ? `${checked.length} checked` : "",
        fix.length ? `${fix.length} need fixing` : "",
        undone.length ? `${undone.length} undone` : "",
      ].filter(Boolean);
      if (summary.length === 0) continue;
      const note = [
        done.length ? `Done: ${titles(done)}.` : "",
        started.length ? `Started: ${titles(started)}.` : "",
        checked.length ? `Checked: ${titles(checked)}.` : "",
        fix.length ? `Needs fixing: ${titles(fix)}.` : "",
        undone.length ? `Undone: ${titles(undone)}.` : "",
      ]
        .filter(Boolean)
        .join(" ");
      const where = [g.place.building, g.place.floor].filter(Boolean).join(" · ") || "Site works";
      const photos = photoRows
        .filter((p) => g.steps.has(p.step_id) && indiaDate(p.created_at) === g.date && photoUrl.get(p.id))
        .map((p, i) => ({
          id: `${PROGRESSION_EVENT_PREFIX}photo:${p.id}`,
          timeline_event_id: `${PROGRESSION_EVENT_PREFIX}${key}`,
          image_url: photoUrl.get(p.id)!,
          storage_path: null,
          caption: stepTitle.get(p.step_id) ?? null,
          sort_order: i,
          created_at: p.created_at,
          updated_at: p.created_at,
          deleted_at: null,
        }));
      out.push({
        id: `${PROGRESSION_EVENT_PREFIX}${key}`,
        project_id: projectId,
        event_date: g.date,
        title: `Checklist — ${where}: ${summary.join(", ")}`,
        progress_note: note,
        tour_id: null,
        report_id: null,
        sort_order: 0,
        status: done.length ? "completed" : "in_progress",
        author_name: [...g.actors].join(", ") || null,
        building: g.place.building,
        floor: g.place.floor,
        created_at: g.lastAt,
        updated_at: g.lastAt,
        deleted_at: null,
        timeline_photos: photos,
        checklist: {
          place: where,
          done: done.length,
          started: started.length,
          checked: checked.length,
          fixing: fix.length,
          undone: undone.length,
          steps: { done: list(done), started: list(started), checked: list(checked), fixing: list(fix), undone: list(undone) },
        },
      } as unknown as ProgressionTimelineEvent);
    }
    return out;
  } catch (err) {
    console.error("[timeline:progression] failed:", err);
    return [];
  }
}
