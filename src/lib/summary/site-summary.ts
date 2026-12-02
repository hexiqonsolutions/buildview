import { isOpenIssueStatus } from "@/lib/issues/status";

/**
 * "This week on site": a short project summary built from real site data
 * (checklist %, plan, this week's checklist work, scans, issues, reports).
 * Pure and rule-based; each fact appears in one section only.
 */

export type SiteSummaryTone = "ahead" | "on_track" | "behind" | "unplanned" | "none";

export type SiteSummaryItem = { text: string; level?: "high" | "medium" };

export type SiteSummary = {
  headline: string;
  /** Short status chip, e.g. "Behind 16 pts". Null when there is no plan. */
  status: { tone: SiteSummaryTone; label: string } | null;
  thisWeek: SiteSummaryItem[];
  watchOut: SiteSummaryItem[];
  nextUp: SiteSummaryItem[];
};

export type SiteSummaryInput = {
  projectName: string;
  /** YYYY-MM-DD (India) */
  today: string;
  progression: {
    actual: number;
    planned: number | null;
    floors: { name: string; actual: number; planned: number | null; inProgress: number }[];
    pendingReviewCount: number;
  } | null;
  checklistDays: { date: string; place: string; done: number; started: number; checked: number; fixing: number }[];
  issues: { id: string; title: string; priority: string; status: string; created_at: string }[];
  scans: { name: string; date: string }[];
  reports: { title: string; date: string }[];
};

const DAY = 86_400_000;
const daysBetween = (from: string, to: string) => Math.round((Date.parse(to.slice(0, 10)) - Date.parse(from.slice(0, 10))) / DAY);
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const pct = (v: number) => `${Math.round(v)}%`;

/** Same title reported more than once → one line with "(×2)". */
function groupIssues<T extends { title: string }>(issues: T[]): { issue: T; count: number }[] {
  const byTitle = new Map<string, { issue: T; count: number }>();
  for (const i of issues) {
    const key = i.title.trim().toLowerCase();
    const cur = byTitle.get(key);
    if (cur) cur.count += 1;
    else byTitle.set(key, { issue: i, count: 1 });
  }
  return [...byTitle.values()];
}

export function buildSiteSummary(input: SiteSummaryInput): SiteSummary {
  const { today, progression } = input;
  const weekStart = new Date(Date.parse(today) - 6 * DAY).toISOString().slice(0, 10);
  const inWeek = (d: string) => d.slice(0, 10) >= weekStart && d.slice(0, 10) <= today;

  // ---------------------------------------------------------- headline
  let headline: string;
  let status: SiteSummary["status"] = null;
  const behindFloors = (progression?.floors ?? [])
    .filter((f) => f.planned != null && f.planned - f.actual >= 10)
    .sort((a, b) => b.planned! - b.actual - (a.planned! - a.actual));
  if (progression) {
    const { actual, planned } = progression;
    if (planned == null) {
      headline = `${input.projectName} is ${pct(actual)} done. No dates are planned yet, so on track / behind can't be judged.`;
      status = { tone: "unplanned", label: "No plan" };
    } else {
      const gap = Math.round(actual - planned);
      const where = behindFloors[0] ? ` Furthest behind: ${behindFloors[0].name} (${pct(behindFloors[0].actual)} of ${pct(behindFloors[0].planned!)} planned).` : "";
      if (gap >= 0) {
        headline = `${input.projectName} is ${pct(actual)} done against ${pct(planned)} planned${gap > 0 ? `, ${gap} pts ahead` : ", on plan"}.${where}`;
        status = gap > 0 ? { tone: "ahead", label: `Ahead ${gap} pts` } : { tone: "on_track", label: "On track" };
      } else {
        headline = `${input.projectName} is ${pct(actual)} done against ${pct(planned)} planned, ${-gap} pts behind.${where}`;
        status = { tone: -gap < 5 ? "on_track" : "behind", label: -gap < 5 ? "On track" : `Behind ${-gap} pts` };
      }
    }
  } else {
    const open = input.issues.filter((i) => isOpenIssueStatus(i.status)).length;
    headline = `${input.projectName}: ${plural(open, "open issue")}, ${plural(input.scans.length, "scan")} and ${plural(input.reports.length, "report")} on file.`;
    status = null;
  }

  // ---------------------------------------------------------- this week
  const thisWeek: SiteSummaryItem[] = [];
  const week = input.checklistDays.filter((d) => inWeek(d.date));
  if (week.length) {
    const done = week.reduce((s, d) => s + d.done, 0);
    const started = week.reduce((s, d) => s + d.started, 0);
    const checked = week.reduce((s, d) => s + d.checked, 0);
    const byPlace = new Map<string, number>();
    for (const d of week) byPlace.set(d.place, (byPlace.get(d.place) ?? 0) + d.done + d.started);
    const places = [...byPlace].sort((a, b) => b[1] - a[1]);
    const parts = [done ? `${plural(done, "step")} done` : "", started ? `${started} started` : "", checked ? `${checked} checked` : ""].filter(Boolean);
    if (parts.length) {
      thisWeek.push({
        text: `Checklist: ${parts.join(", ")} across ${plural(places.length, "place")}${places.length > 1 ? `; most at ${places[0][0]}` : ` (${places[0][0]})`}.`,
      });
    }
  }
  const newScans = input.scans.filter((s) => inWeek(s.date));
  if (newScans.length) thisWeek.push({ text: `New scan${newScans.length > 1 ? "s" : ""}: ${newScans.map((s) => s.name).join(", ")}.` });
  const newIssues = input.issues.filter((i) => inWeek(i.created_at));
  if (newIssues.length) thisWeek.push({ text: `${plural(newIssues.length, "issue")} reported.` });
  const newReports = input.reports.filter((r) => inWeek(r.date));
  if (newReports.length) thisWeek.push({ text: `${plural(newReports.length, "report")} uploaded: ${newReports.map((r) => r.title).join(", ")}.` });

  // ---------------------------------------------------------- watch out
  const watchOut: SiteSummaryItem[] = [];
  if (!thisWeek.length) watchOut.push({ text: "No site activity recorded in the last 7 days.", level: "medium" });
  for (const f of behindFloors.slice(0, 2)) {
    watchOut.push({ text: `${f.name} is ${Math.round(f.planned! - f.actual)} pts behind (${pct(f.actual)} of ${pct(f.planned!)} planned).`, level: f.planned! - f.actual >= 20 ? "high" : "medium" });
  }
  if (behindFloors.length > 2) watchOut.push({ text: `${plural(behindFloors.length - 2, "more floor")} behind plan.`, level: "medium" });

  const open = input.issues.filter((i) => isOpenIssueStatus(i.status));
  const urgent = groupIssues(open.filter((i) => i.priority === "critical" || i.priority === "high")).sort(
    (a, b) => (a.issue.priority === "critical" ? 0 : 1) - (b.issue.priority === "critical" ? 0 : 1) || a.issue.created_at.localeCompare(b.issue.created_at)
  );
  for (const { issue, count } of urgent.slice(0, 3)) {
    const age = daysBetween(issue.created_at, today);
    watchOut.push({
      text: `${issue.title}${count > 1 ? ` (×${count})` : ""}: ${issue.priority}, open ${age <= 0 ? "since today" : plural(age, "day")}.`,
      level: "high",
    });
  }
  if (urgent.length > 3) watchOut.push({ text: `${plural(urgent.length - 3, "more urgent issue")} open.`, level: "high" });
  const stale = groupIssues(open.filter((i) => i.priority !== "critical" && i.priority !== "high" && daysBetween(i.created_at, today) > 14));
  if (stale.length) watchOut.push({ text: `${plural(stale.length, "other issue")} open for more than 2 weeks.`, level: "medium" });

  const fixing = input.checklistDays.filter((d) => daysBetween(d.date, today) <= 14).reduce((s, d) => s + d.fixing, 0);
  if (fixing) watchOut.push({ text: `${plural(fixing, "step")} sent back for fixing in the last 2 weeks.`, level: "medium" });

  const lastScan = [...input.scans].sort((a, b) => b.date.localeCompare(a.date))[0];
  if (lastScan && daysBetween(lastScan.date, today) > 30) {
    watchOut.push({ text: `Last 360° scan was ${daysBetween(lastScan.date, today)} days ago.`, level: "medium" });
  }

  // ---------------------------------------------------------- next up
  const nextUp: SiteSummaryItem[] = [];
  if (progression && progression.pendingReviewCount > 0) {
    nextUp.push({ text: `${plural(progression.pendingReviewCount, "step")} done and waiting for a check.` });
  }
  const active = (progression?.floors ?? []).filter((f) => f.inProgress > 0).sort((a, b) => b.inProgress - a.inProgress);
  if (active.length) {
    nextUp.push({
      text: `Finish work in progress on ${active.slice(0, 3).map((f) => `${f.name} (${f.inProgress})`).join(", ")}${active.length > 3 ? ` and ${plural(active.length - 3, "more place")}` : ""}.`,
    });
  }
  if (progression && progression.planned == null) nextUp.push({ text: "Plan phase dates in Progression to track on track / behind." });
  if (!lastScan) nextUp.push({ text: "Add the first 360° scan of the site." });
  if (input.reports.length === 0 && progression && progression.actual > 0) nextUp.push({ text: "Upload a progress report for the client." });

  return { headline, status, thisWeek, watchOut, nextUp };
}

/** Same facts on the page and on the server (for the AI-written version). */
export function siteSummaryInputFrom(a: {
  projectName: string;
  today: string;
  progression: {
    completion: { actual: number; planned: number | null; floors: { floorId: string; actual: number; planned: number | null }[] };
    combinedFloors: { floorId: string; buildingName: string; floorName: string; inProgressCount: number }[];
    pendingReviewCount: number;
  } | null;
  progressionTimeline: { event_date: string }[];
  issues: { id: string; title: string; priority: string; status: string; created_at: string }[];
  tours: { name: string; capture_date: string | null; created_at: string }[];
  reports: { title: string; report_date: string | null; created_at: string }[];
}): SiteSummaryInput {
  const names = new Map((a.progression?.combinedFloors ?? []).map((f) => [f.floorId, f]));
  return {
    projectName: a.projectName,
    today: a.today,
    progression: a.progression
      ? {
          actual: a.progression.completion.actual,
          planned: a.progression.completion.planned,
          floors: a.progression.completion.floors.map((f) => {
            const meta = names.get(f.floorId);
            return {
              name: meta ? `${meta.buildingName} · ${meta.floorName}` : "A floor",
              actual: f.actual,
              planned: f.planned,
              inProgress: meta?.inProgressCount ?? 0,
            };
          }),
          pendingReviewCount: a.progression.pendingReviewCount,
        }
      : null,
    checklistDays: a.progressionTimeline.flatMap((e) => {
      const c = (e as { checklist?: { place: string; done: number; started: number; checked: number; fixing: number } }).checklist;
      return c ? [{ date: e.event_date, place: c.place, done: c.done, started: c.started, checked: c.checked, fixing: c.fixing }] : [];
    }),
    issues: a.issues.map((i) => ({ id: i.id, title: i.title, priority: i.priority, status: i.status, created_at: i.created_at })),
    scans: a.tours.map((t) => ({ name: t.name, date: t.capture_date ?? t.created_at })),
    reports: a.reports.map((r) => ({ title: r.title, date: r.report_date ?? r.created_at })),
  };
}

export const indiaToday = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
