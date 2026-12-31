import type { MaterialStage, MaterialUnit } from "@/lib/materials/catalog";

/**
 * Sizes → material quantities. Pure, so it runs the same in the browser
 * preview and on the server, and can be tested on its own.
 *
 * All lengths are in metres (steel bar diameter in mm). The rates are common
 * Indian planning rates; every project can change them.
 */

export const WORK_KINDS = ["concrete", "wall", "room", "outside", "waterproofing", "opening", "bars"] as const;
export type WorkKind = (typeof WORK_KINDS)[number];

type FieldKey = "length" | "width" | "height" | "tileHeight" | "openings";
type Field = { key: FieldKey; label: string; required: boolean; min: number; max: number; hint?: string };
const field = (key: FieldKey, label: string, min: number, max: number, extra: Partial<Field> = {}): Field => ({ key, label, required: true, min, max, ...extra });
const openings = field("openings", "Doors and windows to deduct (sq m)", 0, 2000, { required: false });

/** What each kind of work asks for. min/max only flag unusual sizes for a second look. */
export const WORK: Record<WorkKind, { label: string; add: string; types: { key: string; label: string }[]; fields: Field[] }> = {
  concrete: {
    label: "Concrete",
    add: "Slab, beam, column or footing",
    types: [
      { key: "slab", label: "Slab" },
      { key: "beam", label: "Beam" },
      { key: "column", label: "Column" },
      { key: "footing", label: "Footing" },
      { key: "rcc_wall", label: "RCC wall" },
      { key: "stair", label: "Staircase" },
    ],
    fields: [field("length", "Length (m)", 0.1, 150), field("width", "Width (m)", 0.1, 100), field("height", "Thickness or height (m)", 0.07, 6)],
  },
  wall: {
    label: "Block and brick walls",
    add: "Block or brick wall",
    types: [
      { key: "aac", label: "AAC blocks" },
      { key: "block", label: "Concrete blocks" },
      { key: "brick", label: "Red bricks" },
    ],
    fields: [field("length", "Length (m)", 0.2, 500), field("height", "Height (m)", 0.3, 6), field("width", "Thickness (m)", 0.07, 0.4), openings],
  },
  room: {
    label: "Rooms",
    add: "Room (flooring, plaster and paint)",
    types: [
      { key: "floor_tiles", label: "Floor tiles" },
      { key: "antiskid_tiles", label: "Anti-skid tiles" },
      { key: "marble", label: "Marble" },
      { key: "granite", label: "Granite" },
      { key: "wood_floor", label: "Wooden flooring" },
      { key: "none", label: "No flooring" },
    ],
    fields: [
      field("length", "Length (m)", 0.8, 40),
      field("width", "Width (m)", 0.8, 40),
      field("height", "Height (m)", 2.1, 6),
      field("tileHeight", "Wall tile height (m)", 0, 4, { required: false, hint: "For bathrooms and kitchens. Leave empty for none." }),
      openings,
    ],
  },
  outside: {
    label: "Outside walls",
    add: "Outside wall (plaster and paint)",
    types: [{ key: "paint", label: "Plaster and paint" }],
    fields: [field("length", "Length (m)", 0.5, 1000), field("height", "Height (m)", 0.5, 200), openings],
  },
  waterproofing: {
    label: "Waterproofing",
    add: "Waterproofing area",
    types: [{ key: "coating", label: "Coating" }],
    fields: [field("length", "Length (m)", 0.5, 200), field("width", "Width (m)", 0.5, 200)],
  },
  opening: {
    label: "Doors and windows",
    add: "Doors or windows",
    types: [
      { key: "door", label: "Door" },
      { key: "window", label: "Window" },
    ],
    fields: [],
  },
  bars: {
    label: "Steel from bar schedule",
    add: "Steel bars from the bar schedule",
    types: [8, 10, 12, 16, 20, 25, 32].map((d) => ({ key: String(d), label: `${d} mm` })),
    fields: [field("length", "Length of one bar (m)", 0.1, 100)],
  },
};
export const typeLabel = (kind: WorkKind, type: string): string => WORK[kind].types.find((t) => t.key === type)?.label ?? type;

export type WorkItem = {
  id: string;
  kind: WorkKind;
  type: string;
  label: string;
  /** Same size on each of these floors; empty = whole project, once. */
  floorIds: string[];
  /** How many of this size (on each floor). */
  count: number;
  length: number | null;
  width: number | null;
  height: number | null;
  tileHeight: number | null;
  openings: number | null;
  /** Drawing it was read from; null when typed in. */
  fileId: string | null;
  /** Where on the drawing, e.g. "Sheet A-101". */
  source: string | null;
  /** Read from a drawing but not clear; cleared when someone confirms it. */
  check: boolean;
};

export type CalcSettings = {
  concrete: "site" | "rmc";
  /** Estimate steel from concrete, or use only the bar schedule rows. */
  steel: "estimate" | "bars";
};
export const DEFAULT_SETTINGS: CalcSettings = { concrete: "site", steel: "estimate" };

const RATE_GROUPS = [
  {
    label: "Concrete, per cu m (about M20)",
    rates: [
      ["concrete_cement", "Cement (bags)", 8],
      ["concrete_sand", "Sand (cu m)", 0.45],
      ["concrete_agg20", "Aggregate 20 mm (cu m)", 0.54],
      ["concrete_agg10", "Aggregate 10 mm (cu m)", 0.36],
    ],
  },
  {
    label: "Steel, kg per cu m of concrete",
    rates: [
      ["steel_slab", "Slab", 80],
      ["steel_beam", "Beam", 120],
      ["steel_column", "Column", 160],
      ["steel_footing", "Footing", 60],
      ["steel_rcc_wall", "RCC wall", 90],
      ["steel_stair", "Staircase", 85],
      ["binding_wire", "Binding wire (kg per 1,000 kg of steel)", 10],
    ],
  },
  {
    label: "Walls",
    rates: [
      ["aac_nos", "AAC blocks per sq m (600 × 200 mm)", 8.33],
      ["aac_adhesive", "Block adhesive bags per cu m of AAC wall", 0.7],
      ["block_nos", "Concrete blocks per sq m (400 × 200 mm)", 12.5],
      ["block_cement", "Cement bags per cu m of block wall", 0.55],
      ["block_sand", "Sand (cu m) per cu m of block wall", 0.115],
      ["brick_nos", "Bricks per cu m", 500],
      ["brick_cement", "Cement bags per cu m of brick wall", 1.3],
      ["brick_sand", "Sand (cu m) per cu m of brick wall", 0.28],
    ],
  },
  {
    label: "Plaster, per sq m",
    rates: [
      ["plaster_in_cement", "Inside walls 12 mm: cement (bags)", 0.08],
      ["plaster_in_sand", "Inside walls 12 mm: sand (cu m)", 0.0167],
      ["plaster_ceiling_cement", "Ceiling 6 mm: cement (bags)", 0.056],
      ["plaster_ceiling_sand", "Ceiling 6 mm: sand (cu m)", 0.0078],
      ["plaster_out_cement", "Outside walls 20 mm: cement (bags)", 0.187],
      ["plaster_out_sand", "Outside walls 20 mm: sand (cu m)", 0.026],
    ],
  },
  {
    label: "Flooring and tiles, per sq m",
    rates: [
      ["tile_adhesive", "Tile adhesive (20 kg bags)", 0.22],
      ["tile_grout", "Grout (kg)", 0.3],
      ["stone_cement", "Marble / granite bed: cement (bags)", 0.23],
      ["stone_sand", "Marble / granite bed: sand (cu m)", 0.032],
    ],
  },
  {
    label: "Paint and waterproofing, per sq m",
    rates: [
      ["putty", "Wall putty (40 kg bags)", 0.0375],
      ["primer", "Inside primer (litres)", 0.1],
      ["paint", "Inside paint, 2 coats (litres)", 0.17],
      ["ext_primer", "Outside primer (litres)", 0.12],
      ["ext_paint", "Outside paint, 2 coats (litres)", 0.25],
      ["wp_coating", "Waterproofing coating (kg)", 1.8],
    ],
  },
  {
    label: "Wastage (%)",
    rates: [
      ["waste_concrete", "Cement, sand, aggregate, concrete", 3],
      ["waste_steel", "Steel", 5],
      ["waste_walls", "Blocks, bricks and adhesive", 5],
      ["waste_tiles", "Tiles, stone and flooring", 8],
      ["waste_finish", "Putty, primer, paint, coating", 5],
    ],
  },
] as const;

export type RateKey = (typeof RATE_GROUPS)[number]["rates"][number][0];
export type Rates = Record<RateKey, number>;
type RateInfo = { key: RateKey; label: string; value: number };
export const RATES: { label: string; rates: RateInfo[] }[] = RATE_GROUPS.map((g) => ({
  label: g.label,
  rates: g.rates.map(([key, label, value]) => ({ key, label, value })),
}));
export const DEFAULT_RATES = Object.fromEntries(RATES.flatMap((g) => g.rates.map((r) => [r.key, r.value]))) as Rates;

/** Required sizes that are missing or not above zero. */
export function missingFields(item: WorkItem): string[] {
  const missing = WORK[item.kind].fields.filter((f) => f.required && !((item[f.key] ?? 0) > 0)).map((f) => f.label);
  if (!(item.count > 0)) missing.push("How many");
  return missing;
}

/** Sizes outside the usual range: probably feet, mm or a typing slip. */
export function unusualFields(item: WorkItem): string[] {
  const odd = WORK[item.kind].fields
    .filter((f) => {
      const v = item[f.key];
      return v != null && v > 0 && (v < f.min || v > f.max);
    })
    .map((f) => f.label);
  if ((item.openings ?? 0) > 0 && (item.openings ?? 0) >= wallArea(item)) odd.push(openings.label);
  return odd;
}

const wallArea = (i: WorkItem): number => (i.kind === "room" ? 2 * ((i.length ?? 0) + (i.width ?? 0)) : (i.length ?? 0)) * (i.height ?? 0);

export type CalcPart = { work: string; amount: number; unit: string; rate: number; waste: number };
export type CalcRow = { catalogKey: string; unit: MaterialUnit; stage: MaterialStage; floorId: string | null; quantity: number; parts: CalcPart[] };

/** Quantities per material, stage and floor. Rows with a missing size are left out. */
export function calculate(items: WorkItem[], rates: Rates, settings: CalcSettings): CalcRow[] {
  const rows = new Map<string, CalcRow & { raw: number }>();

  for (const item of items) {
    if (missingFields(item).length) continue;
    const n = item.count;
    const [l, w, h] = [item.length ?? 0, item.width ?? 0, item.height ?? 0];
    const less = item.openings ?? 0;

    for (const floorId of item.floorIds.length ? item.floorIds : [null]) {
      const put = (catalogKey: string, unit: MaterialUnit, stage: MaterialStage, work: string, amount: number, workUnit: string, rate: number, waste: number) => {
        const raw = amount * rate * (1 + waste / 100);
        if (!(raw > 0)) return;
        const key = `${catalogKey}|${stage}|${floorId ?? ""}`;
        const row = rows.get(key) ?? { catalogKey, unit, stage, floorId, quantity: 0, parts: [], raw: 0 };
        row.raw += raw;
        const part = row.parts.find((p) => p.work === work && p.rate === rate);
        if (part) part.amount += amount;
        else row.parts.push({ work, amount, unit: workUnit, rate, waste });
        rows.set(key, row);
      };

      switch (item.kind) {
        case "concrete": {
          const vol = l * w * h * n;
          const name = typeLabel("concrete", item.type);
          const waste = rates.waste_concrete;
          if (settings.concrete === "rmc") put("rmc", "cu m", "structure", name, vol, "cu m", 1, waste);
          else {
            put("cement", "bag", "structure", name, vol, "cu m", rates.concrete_cement, waste);
            put("river_sand", "cu m", "structure", name, vol, "cu m", rates.concrete_sand, waste);
            put("aggregate_20", "cu m", "structure", name, vol, "cu m", rates.concrete_agg20, waste);
            put("aggregate_10", "cu m", "structure", name, vol, "cu m", rates.concrete_agg10, waste);
          }
          if (settings.steel === "estimate") {
            const kg = rates[`steel_${item.type}` as RateKey] ?? 0;
            put("steel_all", "kg", "structure", name, vol, "cu m", kg, rates.waste_steel);
            put("binding_wire", "kg", "structure", "Steel", vol * kg, "kg", rates.binding_wire / 1000, rates.waste_steel);
          }
          break;
        }
        case "bars": {
          if (settings.steel !== "bars") break;
          const d = Number(item.type);
          const kg = ((d * d) / 162) * l * n; // standard weight of a bar per metre
          put(`steel_${d}`, "kg", "structure", `${d} mm bars`, kg, "kg", 1, rates.waste_steel);
          put("binding_wire", "kg", "structure", "Steel", kg, "kg", rates.binding_wire / 1000, rates.waste_steel);
          break;
        }
        case "wall": {
          const area = Math.max(0, l * h - less) * n;
          const vol = area * w;
          const name = `${typeLabel("wall", item.type)} wall`;
          const waste = rates.waste_walls;
          if (item.type === "aac") {
            put("aac_block", "nos", "walls", name, area, "sq m", rates.aac_nos, waste);
            put("block_adhesive", "bag", "walls", name, vol, "cu m", rates.aac_adhesive, waste);
          } else if (item.type === "block") {
            put("concrete_block", "nos", "walls", name, area, "sq m", rates.block_nos, waste);
            put("cement", "bag", "walls", name, vol, "cu m", rates.block_cement, rates.waste_concrete);
            put("river_sand", "cu m", "walls", name, vol, "cu m", rates.block_sand, rates.waste_concrete);
          } else {
            put("red_brick", "nos", "walls", name, vol, "cu m", rates.brick_nos, waste);
            put("cement", "bag", "walls", name, vol, "cu m", rates.brick_cement, rates.waste_concrete);
            put("river_sand", "cu m", "walls", name, vol, "cu m", rates.brick_sand, rates.waste_concrete);
          }
          break;
        }
        case "room": {
          const floor = l * w * n;
          const around = 2 * (l + w);
          const walls = Math.max(0, around * h - less) * n;
          // Openings are shared between the tiled and painted parts by height.
          const tiled = walls * (h > 0 ? Math.min(item.tileHeight ?? 0, h) / h : 0);
          const painted = walls - tiled + floor;
          put("cement", "bag", "plaster", "Inside wall plaster", walls, "sq m", rates.plaster_in_cement, rates.waste_concrete);
          put("plaster_sand", "cu m", "plaster", "Inside wall plaster", walls, "sq m", rates.plaster_in_sand, rates.waste_concrete);
          put("cement", "bag", "plaster", "Ceiling plaster", floor, "sq m", rates.plaster_ceiling_cement, rates.waste_concrete);
          put("plaster_sand", "cu m", "plaster", "Ceiling plaster", floor, "sq m", rates.plaster_ceiling_sand, rates.waste_concrete);

          if (item.type !== "none") {
            put(item.type, "sq m", "flooring", "Floor", floor, "sq m", 1, rates.waste_tiles);
            // No skirting where the walls are tiled.
            if (tiled === 0) put("skirting", "m", "flooring", "Skirting", around * n, "m", 1, rates.waste_tiles);
          }
          const stone = item.type === "marble" || item.type === "granite";
          if (stone) {
            put("cement", "bag", "flooring", "Stone bed", floor, "sq m", rates.stone_cement, rates.waste_concrete);
            put("river_sand", "cu m", "flooring", "Stone bed", floor, "sq m", rates.stone_sand, rates.waste_concrete);
          }
          put("wall_tiles", "sq m", "flooring", "Wall tiles", tiled, "sq m", 1, rates.waste_tiles);
          const fixed = tiled + (item.type === "floor_tiles" || item.type === "antiskid_tiles" ? floor : 0);
          put("tile_adhesive", "bag", "flooring", "Tiles", fixed, "sq m", rates.tile_adhesive, rates.waste_tiles);
          put("grout", "kg", "flooring", "Tiles", fixed, "sq m", rates.tile_grout, rates.waste_tiles);

          put("putty", "bag", "painting", "Walls and ceiling", painted, "sq m", rates.putty, rates.waste_finish);
          put("primer", "litre", "painting", "Walls and ceiling", painted, "sq m", rates.primer, rates.waste_finish);
          put("interior_paint", "litre", "painting", "Walls and ceiling", painted, "sq m", rates.paint, rates.waste_finish);
          break;
        }
        case "outside": {
          const area = Math.max(0, l * h - less) * n;
          put("cement", "bag", "outside", "Outside plaster", area, "sq m", rates.plaster_out_cement, rates.waste_concrete);
          put("plaster_sand", "cu m", "outside", "Outside plaster", area, "sq m", rates.plaster_out_sand, rates.waste_concrete);
          put("exterior_primer", "litre", "outside", "Outside walls", area, "sq m", rates.ext_primer, rates.waste_finish);
          put("exterior_paint", "litre", "outside", "Outside walls", area, "sq m", rates.ext_paint, rates.waste_finish);
          break;
        }
        case "waterproofing":
          put("wp_coating", "kg", "waterproofing", "Waterproofing", l * w * n, "sq m", rates.wp_coating, rates.waste_finish);
          break;
        case "opening":
          if (item.type === "door") {
            put("door_frame", "nos", "doors", "Doors", n, "nos", 1, 0);
            put("door_shutter", "nos", "doors", "Doors", n, "nos", 1, 0);
            put("door_hardware", "set", "doors", "Doors", n, "nos", 1, 0);
          } else put("window", "nos", "doors", "Windows", n, "nos", 1, 0);
          break;
      }
    }
  }
  return [...rows.values()].map(({ raw, ...row }) => ({ ...row, quantity: roundUp(raw, row.unit) }));
}

/** A typed length in metres. Plain numbers are metres; also 150mm, 15cm, 12'6", 9". Null when it isn't a length. */
export function parseLength(text: string): number | null {
  const s = text.trim().toLowerCase().replace(/[’′]/g, "'").replace(/[”″]|''/g, '"').replace(/,/g, "");
  const num = "(\\d+(?:\\.\\d+)?|\\.\\d+)";
  const metric = s.match(new RegExp(`^${num}\\s*(mm|cm|m)?$`));
  const feet = s.match(new RegExp(`^${num}\\s*(?:'|ft|feet)\\s*-?\\s*(?:${num}\\s*(?:"|in|inch|inches)?)?$`));
  const inches = s.match(new RegExp(`^${num}\\s*(?:"|in|inch|inches)$`));
  let m: number;
  if (metric) m = Number(metric[1]) / (metric[2] === "mm" ? 1000 : metric[2] === "cm" ? 100 : 1);
  else if (feet) m = Number(feet[1]) * 0.3048 + Number(feet[2] ?? 0) * 0.0254;
  else if (inches) m = Number(inches[1]) * 0.0254;
  else return null;
  return Math.round(m * 1000) / 1000;
}

/** Rounds up to something you can order: whole bags, blocks and kg; 0.1 for the rest. */
export function roundUp(n: number, unit: string): number {
  const step = ["bag", "nos", "set", "kg"].includes(unit) ? 1 : unit === "tonne" ? 0.001 : 0.1;
  return Math.round(Math.ceil(n / step - 1e-6) * step * 1000) / 1000;
}

/** How many of each unit make one base unit, for the units that measure the same thing. */
const SAME: Record<string, number>[] = [
  { kg: 1000, tonne: 1 },
  { "cu m": 1, "cu ft": 35.3147, brass: 0.353147 },
  { "sq m": 1, "sq ft": 10.7639 },
  { m: 1, ft: 3.28084 },
];

/** Converts to the unit the project already keeps the material in; null if it can't be. */
export function convertQuantity(quantity: number, from: string, to: string): number | null {
  if (from === to) return quantity;
  const set = SAME.find((s) => from in s && to in s);
  return set ? roundUp((quantity * set[to]) / set[from], to) : null;
}
