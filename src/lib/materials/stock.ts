import type { MaterialStage } from "@/lib/materials/catalog";

/** Stock and required-quantity maths. Pure, so it can be tested on its own. */

export type EntryKind = "inward" | "outward" | "return" | "damage" | "count";

export type MaterialTotals = { inward: number; outward: number; returned: number; damaged: number; counted: number };
export const NO_TOTALS: MaterialTotals = { inward: 0, outward: 0, returned: 0, damaged: 0, counted: 0 };

/** Quantities keep 3 decimals; this removes floating-point dust. */
export const round3 = (n: number): number => Math.round((n + Number.EPSILON) * 1000) / 1000;

export const stockOf = (t: MaterialTotals): number =>
  round3(t.inward + t.returned - t.outward - t.damaged + t.counted);

/** Issued and not returned: used up, or still out with a team for returnable items. */
export const usedOf = (t: MaterialTotals): number => round3(t.outward - t.returned);

export type StockState = "out" | "low" | "ok";
export function stockState(stock: number, lowStock: number | null): StockState {
  if (stock <= 0) return "out";
  return lowStock != null && stock <= lowStock ? "low" : "ok";
}

export type PlanRow = { stage: MaterialStage; floorId: string | null; quantity: number };
export type UsageRow = { stage: string | null; floorId: string | null; used: number };
export type RequiredLine = PlanRow & { used: number; over: number };

export type Required = {
  planned: number;
  used: number;
  /** Still to order: planned, less what is used and what is in stock. */
  toOrder: number;
  over: number;
  lines: RequiredLine[];
  /** Used in a stage or floor that has no required quantity. */
  unplannedUse: number;
};

/**
 * Required vs used. Use is matched to the plan for its own floor; where a floor
 * has none, it counts against that stage's whole-project quantity.
 */
export function requiredFor(plans: PlanRow[], usage: UsageRow[], stock: number): Required {
  const key = (stage: string | null, floorId: string | null) => `${stage}|${floorId ?? ""}`;
  const usedBy = new Map(plans.map((p) => [key(p.stage, p.floorId), 0]));
  let unplannedUse = 0;
  let used = 0;
  for (const u of usage) {
    used += u.used;
    const own = key(u.stage, u.floorId);
    const whole = key(u.stage, null);
    const target = usedBy.has(own) ? own : usedBy.has(whole) ? whole : null;
    if (target) usedBy.set(target, (usedBy.get(target) ?? 0) + u.used);
    else unplannedUse += u.used;
  }
  const lines = plans.map((p) => {
    const lineUsed = round3(usedBy.get(key(p.stage, p.floorId)) ?? 0);
    return { ...p, used: lineUsed, over: round3(Math.max(0, lineUsed - p.quantity)) };
  });
  const planned = round3(plans.reduce((s, p) => s + p.quantity, 0));
  // What each planned line still needs; over-use on one floor doesn't shrink another floor's need.
  const stillNeeded = lines.reduce((s, l) => s + Math.max(0, l.quantity - l.used), 0);
  return {
    planned,
    used: round3(used),
    toOrder: round3(Math.max(0, stillNeeded - Math.max(0, stock))),
    over: round3(lines.reduce((s, l) => s + l.over, 0)),
    lines,
    unplannedUse: round3(Math.max(0, unplannedUse)),
  };
}

const NUMBER = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 3 });
const PLURAL: Record<string, string> = {
  bag: "bags", tonne: "tonnes", litre: "litres", roll: "rolls", coil: "coils", box: "boxes", set: "sets", bundle: "bundles",
};
/** "bag" for one, "bags" otherwise; units like kg and sq m never change. */
export const unitLabel = (n: number, unit: string): string => (Math.abs(n) === 1 ? unit : (PLURAL[unit] ?? unit));
export const formatQty = (n: number, unit?: string): string => `${NUMBER.format(n)}${unit ? ` ${unitLabel(n, unit)}` : ""}`;
