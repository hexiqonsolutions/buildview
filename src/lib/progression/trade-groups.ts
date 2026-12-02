/**
 * Trade groups (e.g. MEP = Electrical, Plumbing, …) and per-trade stages
 * (migration 062). Pure helpers shared by the zone table, trade summary and
 * the progress report.
 */

export type GroupableActivity = { key: string; name: string; weight: number; group?: string | null };
export type ScopedStage = { key: string; name: string; credit: number; activityKey?: string | null };

export type TradeColumn<A extends GroupableActivity = GroupableActivity> =
  | { kind: "trade"; key: string; name: string; weight: number; activity: A }
  | { kind: "group"; key: string; name: string; weight: number; members: A[] };

/** Trades in order, with consecutive members of a group folded into one column. */
export function tradeColumns<A extends GroupableActivity>(activities: A[]): TradeColumn<A>[] {
  const out: TradeColumn<A>[] = [];
  for (const a of activities) {
    const group = a.group?.trim();
    const last = out.at(-1);
    if (group && last?.kind === "group" && last.name === group) {
      last.members.push(a);
      last.weight += a.weight;
    } else if (group) {
      out.push({ kind: "group", key: `group:${group}`, name: group, weight: a.weight, members: [a] });
    } else {
      out.push({ kind: "trade", key: a.key, name: a.name, weight: a.weight, activity: a });
    }
  }
  return out;
}

/** Weighted % of a group's members; N/A (null) members left out; null if all N/A. */
export function groupValue(members: { key: string; weight: number }[], valueOf: (key: string) => number | null | undefined): number | null {
  let w = 0;
  let v = 0;
  for (const m of members) {
    const value = valueOf(m.key);
    if (value == null || m.weight <= 0) continue;
    w += m.weight;
    v += m.weight * value;
  }
  return w > 0 ? v / w : null;
}

/** Shared stages (no trade) in order. */
export function sharedStages<S extends ScopedStage>(stages: S[]): S[] {
  return stages.filter((s) => !s.activityKey);
}

/** Stages a trade can take: its own (after the shared first stage), else the shared list. */
export function stagesForActivity<S extends ScopedStage>(stages: S[], activityKey: string): S[] {
  const shared = sharedStages(stages);
  const own = stages.filter((s) => s.activityKey === activityKey).sort((a, b) => a.credit - b.credit);
  if (own.length === 0) return shared;
  return shared.length > 0 ? [shared[0], ...own] : own;
}
