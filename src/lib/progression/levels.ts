/**
 * Level types (migration 063): what a floor is, which checklists it gets and
 * where it sits in the building. Pure; mirrored by reconcile_progression_v2.
 */

export const LEVEL_TYPES = ["basement", "stilt", "ground", "podium", "typical", "refuge", "terrace"] as const;
export type LevelType = (typeof LEVEL_TYPES)[number];

export const LEVEL_TYPE_LABELS: Record<LevelType, string> = {
  basement: "Basement",
  stilt: "Stilt / parking",
  ground: "Ground",
  podium: "Podium",
  typical: "Typical floor",
  refuge: "Refuge floor",
  terrace: "Terrace / roof",
};

/** Bottom to top. Typical and refuge floors share a rank (refuge sits among them). */
export const LEVEL_RANK: Record<LevelType, number> = {
  basement: 0,
  stilt: 1,
  ground: 1,
  podium: 2,
  typical: 3,
  refuge: 3,
  terrace: 4,
};

export function isLevelType(v: unknown): v is LevelType {
  return typeof v === "string" && (LEVEL_TYPES as readonly string[]).includes(v);
}

/** Best guess from a floor's name (used once for existing floors). */
export function guessLevelType(name: string): LevelType {
  const n = name.trim().toLowerCase();
  if (/^(b\s*\d+|basement|lower\s*basement|upper\s*basement|lb|ub)\b/.test(n) || n.includes("basement")) return "basement";
  if (/^(p\s*\d+)$/.test(n) || n.includes("podium")) return "podium";
  if (n.includes("stilt") || n.includes("parking")) return "stilt";
  if (/^(g|gf|ground|ground floor|upper ground|ug|lower ground|lg)$/.test(n) || n.startsWith("ground")) return "ground";
  if (n.includes("refuge")) return "refuge";
  if (n.includes("terrace") || n.includes("roof")) return "terrace";
  return "typical";
}

/** v2 checklist template for a level (mirrors reconcile_progression_v2 in SQL). */
export function levelTemplateKey(levelType: LevelType, track: "pre_slab" | "post_slab", methodKey: string): string {
  if (track === "pre_slab" && (levelType === "basement" || levelType === "terrace")) return `pre_slab_${levelType}_v2`;
  if (track === "post_slab" && ["basement", "stilt", "podium", "refuge", "terrace"].includes(levelType)) return `post_slab_${levelType}_v2`;
  return methodKey;
}

export type QuickSetupInput = {
  basements: number;
  stilt: boolean;
  ground: boolean;
  podiums: number;
  floors: number;
  /** Floor numbers that are refuge floors, e.g. [7, 14]. */
  refuge: number[];
  terrace: boolean;
};

/** Levels for a building, bottom to top. */
export function quickSetupLevels(input: QuickSetupInput): { name: string; type: LevelType }[] {
  const out: { name: string; type: LevelType }[] = [];
  for (let i = input.basements; i >= 1; i--) out.push({ name: `B${i}`, type: "basement" });
  if (input.stilt) out.push({ name: "Stilt", type: "stilt" });
  if (input.ground) out.push({ name: "Ground", type: "ground" });
  for (let i = 1; i <= input.podiums; i++) out.push({ name: `P${i}`, type: "podium" });
  const refuge = new Set(input.refuge);
  for (let i = 1; i <= input.floors; i++) {
    out.push(refuge.has(i) ? { name: `Floor ${i} (Refuge)`, type: "refuge" } : { name: `Floor ${i}`, type: "typical" });
  }
  if (input.terrace) out.push({ name: "Terrace", type: "terrace" });
  return out;
}

/** Order for a building: by rank, then the order already set. */
export function sortLevels<T extends { levelType: LevelType; sortOrder: number }>(levels: T[]): T[] {
  return [...levels].sort((a, b) => LEVEL_RANK[a.levelType] - LEVEL_RANK[b.levelType] || a.sortOrder - b.sortOrder);
}
