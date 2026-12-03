import { plannedPercent, summarize, weightedRollup, type CompletionSummary } from "@/lib/progression/completion";
import type { FloorCompletion, ProjectCompletion } from "@/lib/progression/checklist-completion";

/**
 * Progression v2 % (pure, tested).
 *
 *   phase %     = steps done ÷ applicable steps (N/A and hidden left out)
 *   checklist % = Σ phase% × phase weight ÷ Σ weights of phases with steps
 *   floor %     = Inside: structure + finishing checklists together, by weight
 *   project %   = Inside × split.inside + Outside × split.outside + Site × split.site
 *                 (parts with weight 0 are left out and the rest renormalised)
 *   building %  = Outside: whole-building list + each per-floor outside
 *                 phase averaged over the building's floors (065)
 *   unstarted floors / buildings count as 0%.
 *   A step ticked face by face counts faces done ÷ faces that apply until it
 *   is done (not when only verified work counts).
 */

export type V2StepRecord = {
  status: "pending" | "in_progress" | "completed";
  /** Day it was ended (YYYY-MM-DD), for history. */
  doneDate: string | null;
  verified: boolean;
  na: boolean;
  /** Per-floor outside step: faces that apply and the days faces were done. */
  faces?: { applicable: number; doneDates: (string | null)[] } | null;
};

export type V2Phase = {
  number: number;
  weight: number;
  steps: V2StepRecord[];
  /** % from elsewhere (the façade grid) that replaces the steps' %. */
  override?: number | null;
  /** Planned dates of this phase (migration 061); else the checklist's dates. */
  plannedStart?: string | null;
  plannedEnd?: string | null;
};

export type V2Checklist = {
  /** outside_floor = a floor's outside list (065), rolled up into its building. */
  scope: "floor" | "outside_floor" | "building" | "site";
  floorId: string | null;
  buildingId: string | null;
  track: string;
  plannedStart: string | null;
  plannedEnd: string | null;
  phases: V2Phase[];
};

export type Split = { inside: number; outside: number; site: number };

/** Share of a step that counts (0–1): done = 1; faces done ÷ faces that apply until then. */
export function stepCredit(step: V2StepRecord, date: string | null, verifiedOnly: boolean): number {
  if (step.status === "completed" && (!verifiedOnly || step.verified) && !(date && step.doneDate && step.doneDate > date)) return 1;
  if (verifiedOnly || !step.faces || step.faces.applicable <= 0) return 0;
  const done = step.faces.doneDates.filter((d) => !date || !d || d <= date).length;
  return Math.min(1, done / step.faces.applicable);
}

function phasePercent(phase: V2Phase, date: string | null, verifiedOnly: boolean): number | null {
  if (phase.override != null) return phase.override;
  const applicable = phase.steps.filter((s) => !s.na);
  if (applicable.length === 0) return null;
  return (applicable.reduce((sum, s) => sum + stepCredit(s, date, verifiedOnly), 0) / applicable.length) * 100;
}

/** Weighted parts of a set of checklists (one floor's Inside, one building's Outside…). */
function weightedParts(lists: V2Checklist[], date: string | null, verifiedOnly: boolean) {
  const parts: { percent: number; weight: number }[] = [];
  for (const cl of lists) {
    for (const phase of cl.phases) {
      if (phase.weight <= 0) continue;
      const percent = phasePercent(phase, date, verifiedOnly);
      if (percent != null) parts.push({ percent, weight: phase.weight });
    }
  }
  return parts;
}

/**
 * Parts of a building's Outside: its whole-building lists as they are, and
 * each per-floor phase as one part — the average over the floors that have it.
 */
function outsideParts(lists: V2Checklist[], date: string | null, verifiedOnly: boolean) {
  const parts = weightedParts(lists.filter((c) => c.scope !== "outside_floor"), date, verifiedOnly);
  const byPhase = new Map<number, { weight: number; values: number[] }>();
  for (const cl of lists.filter((c) => c.scope === "outside_floor")) {
    for (const phase of cl.phases) {
      const percent = phasePercent(phase, date, verifiedOnly);
      if (percent == null || phase.weight <= 0) continue;
      const g = byPhase.get(phase.number) ?? { weight: phase.weight, values: [] };
      g.values.push(percent);
      byPhase.set(phase.number, g);
    }
  }
  for (const g of byPhase.values()) parts.push({ percent: g.values.reduce((a, b) => a + b, 0) / g.values.length, weight: g.weight });
  return parts;
}

/** % of a group of checklists, or null when they have no applicable steps. */
export function groupPercent(lists: V2Checklist[], date: string | null = null, verifiedOnly = false): number | null {
  return weightedRollup(weightedParts(lists, date, verifiedOnly));
}

/**
 * Planned % of a group: each phase's date line (its own dates, else its
 * checklist's), weighted by phase weight. Phases with no dates are left out.
 */
export function groupPlanned(lists: V2Checklist[], date: string): number | null {
  return weightedRollup(plannedParts(lists, date));
}

function phasePlanned(cl: V2Checklist, p: V2Phase, date: string): number | null {
  if (p.weight <= 0 || (!p.steps.some((s) => !s.na) && p.override == null)) return null;
  const own = p.plannedStart && p.plannedEnd;
  return plannedPercent(date, own ? p.plannedStart! : cl.plannedStart, own ? p.plannedEnd! : cl.plannedEnd);
}

function plannedParts(lists: V2Checklist[], date: string) {
  const parts: { percent: number; weight: number }[] = [];
  for (const cl of lists) {
    for (const p of cl.phases) {
      const value = phasePlanned(cl, p, date);
      if (value != null) parts.push({ percent: value, weight: p.weight });
    }
  }
  return parts;
}

/** A building's Outside %: whole-building lists + per-floor phases averaged over floors. */
export function outsidePercent(lists: V2Checklist[], date: string | null = null, verifiedOnly = false): number | null {
  return weightedRollup(outsideParts(lists, date, verifiedOnly));
}

/** Planned % of a building's Outside, with per-floor phases averaged over floors. */
export function outsidePlanned(lists: V2Checklist[], date: string): number | null {
  const parts = plannedParts(lists.filter((c) => c.scope !== "outside_floor"), date);
  const byPhase = new Map<number, { weight: number; values: number[] }>();
  for (const cl of lists.filter((c) => c.scope === "outside_floor")) {
    for (const p of cl.phases) {
      const value = phasePlanned(cl, p, date);
      if (value == null) continue;
      const g = byPhase.get(p.number) ?? { weight: p.weight, values: [] };
      g.values.push(value);
      byPhase.set(p.number, g);
    }
  }
  for (const g of byPhase.values()) parts.push({ percent: g.values.reduce((a, b) => a + b, 0) / g.values.length, weight: g.weight });
  return weightedRollup(parts);
}

export function normaliseSplit(raw: unknown): Split {
  const r = (raw ?? {}) as Partial<Record<keyof Split, unknown>>;
  const num = (v: unknown, d: number) => {
    const n = Number(v);
    return Number.isFinite(n) && n >= 0 ? n : d;
  };
  return { inside: num(r.inside, 70), outside: num(r.outside, 20), site: num(r.site, 10) };
}

export type V2Result = ProjectCompletion & {
  parts: {
    inside: { actual: number; planned: number | null };
    outside: { actual: number; planned: number | null };
    site: { actual: number; planned: number | null };
  };
  split: Split;
  buildings: { buildingId: string; actual: number; planned: number | null }[];
};

/**
 * Project completion for a v2 project on `date`.
 * `zoneActual` / `zonePlanned` replace a floor's Inside % when the floor has zones.
 */
export function v2ProjectCompletion(input: {
  checklists: V2Checklist[];
  floorIds: string[];
  buildingIds: string[];
  split: Split;
  date: string;
  verifiedOnly?: boolean;
  /** Ignore work ended after `date` (history / S-curve). */
  asOf?: boolean;
  zoneActual?: Map<string, number>;
  zonePlanned?: Map<string, number>;
}): V2Result {
  const { checklists, date } = input;
  const verifiedOnly = input.verifiedOnly ?? false;
  const cutoff = input.asOf ? date : null;

  const floors: FloorCompletion[] = input.floorIds.map((floorId) => {
    const lists = checklists.filter((c) => c.scope === "floor" && c.floorId === floorId);
    const actual = input.zoneActual?.get(floorId) ?? groupPercent(lists, cutoff, verifiedOnly) ?? 0;
    const planned = input.zonePlanned?.get(floorId) ?? groupPlanned(lists, date);
    return { floorId, actual, planned, summary: summarize(actual, planned) };
  });
  const buildings = input.buildingIds.map((buildingId) => {
    const lists = checklists.filter((c) => (c.scope === "building" || c.scope === "outside_floor") && c.buildingId === buildingId);
    return { buildingId, actual: outsidePercent(lists, cutoff, verifiedOnly) ?? 0, planned: outsidePlanned(lists, date) };
  });
  const siteLists = checklists.filter((c) => c.scope === "site");

  const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
  const avgPlanned = (xs: (number | null)[]) => {
    const v = xs.filter((x): x is number => x != null);
    return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
  };

  const inside = { actual: avg(floors.map((f) => f.actual)) ?? 0, planned: avgPlanned(floors.map((f) => f.planned)) };
  const outside = { actual: avg(buildings.map((b) => b.actual)) ?? 0, planned: avgPlanned(buildings.map((b) => b.planned)) };
  const site = {
    actual: siteLists.length ? (groupPercent(siteLists, cutoff, verifiedOnly) ?? 0) : 0,
    planned: siteLists.length ? groupPlanned(siteLists, date) : null,
  };

  const split = input.split;
  const present = {
    inside: floors.length > 0 && split.inside > 0,
    outside: buildings.length > 0 && split.outside > 0,
    site: siteLists.length > 0 && split.site > 0,
  };
  const actual =
    weightedRollup([
      present.inside ? { percent: inside.actual, weight: split.inside } : null,
      present.outside ? { percent: outside.actual, weight: split.outside } : null,
      present.site ? { percent: site.actual, weight: split.site } : null,
    ].filter((x): x is { percent: number; weight: number } => x != null)) ?? 0;
  const planned = weightedRollup(
    [
      present.inside && inside.planned != null ? { percent: inside.planned, weight: split.inside } : null,
      present.outside && outside.planned != null ? { percent: outside.planned, weight: split.outside } : null,
      present.site && site.planned != null ? { percent: site.planned, weight: split.site } : null,
    ].filter((x): x is { percent: number; weight: number } => x != null)
  );

  // Variance/status compare the scheduled parts' actual with their planned.
  const scheduledActual = weightedRollup(
    [
      present.inside && inside.planned != null ? { percent: inside.actual, weight: split.inside } : null,
      present.outside && outside.planned != null ? { percent: outside.actual, weight: split.outside } : null,
      present.site && site.planned != null ? { percent: site.actual, weight: split.site } : null,
    ].filter((x): x is { percent: number; weight: number } => x != null)
  );
  const base: CompletionSummary = summarize(scheduledActual ?? actual, planned);

  return {
    actual,
    planned,
    summary: { ...base, actual },
    floorCount: floors.length,
    scheduledFloorCount: floors.filter((f) => f.planned != null).length,
    floors,
    parts: { inside, outside, site },
    split,
    buildings,
  };
}
