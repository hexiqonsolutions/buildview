/**
 * Façade grid (migration 062): external plaster per building, tracked by
 * elevation × floor as the scaffold comes down. Pure helpers.
 *
 *   cell credit  = Not started 0 · Base coat 40 · Final coat 80 · Cured 100
 *   façade %     = average credit of the cells that apply (N/A left out;
 *                  cells nobody has touched count as Not started)
 *   It replaces the % of the building's external plaster phase once any cell
 *   has been recorded.
 */

export const FACADE_ELEVATIONS = ["north", "east", "south", "west"] as const;
export type FacadeElevation = (typeof FACADE_ELEVATIONS)[number];

export const FACADE_ELEVATION_LABELS: Record<FacadeElevation, string> = {
  north: "North",
  east: "East",
  south: "South",
  west: "West",
};

export const FACADE_STAGES = [
  { key: "not_started", name: "Not started", credit: 0 },
  { key: "base_coat", name: "Base coat", credit: 40 },
  { key: "final_coat", name: "Final coat", credit: 80 },
  { key: "cured", name: "Cured & checked", credit: 100 },
] as const;
export type FacadeStage = (typeof FACADE_STAGES)[number]["key"] | "na";

/** Template phase stages the façade grid stands in for. */
export const FACADE_PHASE_STAGES = ["External plaster", "External base"];

export type FacadeCellRecord = { floorId: string; elevation: string; stage: string };

export function facadeCredit(stage: string): number | null {
  if (stage === "na") return null;
  return FACADE_STAGES.find((s) => s.key === stage)?.credit ?? 0;
}

/** Façade % for one building, or null when nothing has been recorded yet. */
export function facadePercent(cells: FacadeCellRecord[], floorIds: string[]): number | null {
  if (cells.length === 0 || floorIds.length === 0) return null;
  const byCell = new Map(cells.map((c) => [`${c.floorId}:${c.elevation}`, c.stage]));
  let sum = 0;
  let count = 0;
  for (const floorId of floorIds) {
    for (const elevation of FACADE_ELEVATIONS) {
      const credit = facadeCredit(byCell.get(`${floorId}:${elevation}`) ?? "not_started");
      if (credit == null) continue;
      sum += credit;
      count += 1;
    }
  }
  return count > 0 ? sum / count : null;
}
