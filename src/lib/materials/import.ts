import { MATERIAL_CATALOG, MATERIAL_STAGES, MATERIAL_UNITS, type MaterialStage, type MaterialUnit } from "@/lib/materials/catalog";

/** Reads required quantities pasted from Excel (tabs) or a CSV file. */

export type ImportFloor = { id: string; name: string; label: string };
export type ImportKnown = { name: string; unit: string; category: MaterialStage };
export type ImportRow = {
  line: number;
  name: string;
  quantity: number;
  unit: MaterialUnit;
  stage: MaterialStage;
  floorId: string | null;
  floorLabel: string;
  isNew: boolean;
};
export type ImportResult = { rows: ImportRow[]; errors: { line: number; message: string }[] };

export const MAX_IMPORT_ROWS = 500;

const COLUMNS = {
  material: ["material", "item", "description", "name"],
  quantity: ["quantity", "qty", "required"],
  unit: ["unit", "units", "uom"],
  stage: ["stage", "work stage", "work"],
  floor: ["floor", "level"],
} as const;
type Column = keyof typeof COLUMNS;
const DEFAULT_ORDER: Column[] = ["material", "quantity", "unit", "stage", "floor"];

const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}.]+/gu, " ").trim();

const UNIT_ALIASES: Record<string, MaterialUnit> = {
  bags: "bag", kgs: "kg", kilogram: "kg", mt: "tonne", ton: "tonne", tons: "tonne", tonnes: "tonne",
  cum: "cu m", m3: "cu m", "m³": "cu m", cft: "cu ft", cuft: "cu ft", ft3: "cu ft",
  no: "nos", "no.": "nos", "nos.": "nos", pcs: "nos", pc: "nos", each: "nos", number: "nos", numbers: "nos",
  sqm: "sq m", m2: "sq m", "m²": "sq m", smt: "sq m", sqft: "sq ft", sft: "sq ft", ft2: "sq ft",
  rmt: "m", rm: "m", mtr: "m", metre: "m", meter: "m", metres: "m", meters: "m", rft: "ft", feet: "ft",
  ltr: "litre", ltrs: "litre", l: "litre", lit: "litre", litres: "litre", liter: "litre", liters: "litre",
  rolls: "roll", coils: "coil", boxes: "box", sets: "set", bundles: "bundle",
};
export function parseUnit(raw: string): MaterialUnit | null {
  const u = raw.trim().toLowerCase().replace(/\s+/g, " ");
  if ((MATERIAL_UNITS as readonly string[]).includes(u)) return u as MaterialUnit;
  return UNIT_ALIASES[u] ?? UNIT_ALIASES[u.replace(/[\s.]/g, "")] ?? null;
}

const STAGE_ALIASES: Record<string, MaterialStage> = {
  rcc: "structure", slab: "structure", masonry: "walls", blockwork: "walls", brickwork: "walls", electric: "electrical",
  plaster: "plaster", ceiling: "plaster", ceilings: "plaster", tiling: "flooring", flooring: "flooring", tiles: "flooring",
  doors: "doors", windows: "doors", paint: "painting", external: "outside", exterior: "outside", facade: "outside", site: "site", general: "site",
  ac: "services", fire: "services", gas: "services", cctv: "services",
};
function parseStage(raw: string): MaterialStage | null {
  const s = norm(raw);
  const exact = MATERIAL_STAGES.find((x) => x.key === s || norm(x.label) === s);
  return exact?.key ?? STAGE_ALIASES[s] ?? null;
}

/** Split into cells: tabs when pasted from Excel, else commas with "quotes". */
export function splitTable(text: string): string[][] {
  const src = text.replace(/^\ufeff/, "").replace(/\r\n?/g, "\n");
  const sep = src.includes("\t") ? "\t" : ",";
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"' && cell === "") quoted = true;
    else if (c === sep) { row.push(cell.trim()); cell = ""; }
    else if (c === "\n") { row.push(cell.trim()); rows.push(row); row = []; cell = ""; }
    else cell += c;
  }
  row.push(cell.trim());
  rows.push(row);
  return rows;
}

export function parseRequired(text: string, known: ImportKnown[], floors: ImportFloor[]): ImportResult {
  const table = splitTable(text);
  const first = table.findIndex((r) => r.some(Boolean));
  if (first < 0) return { rows: [], errors: [] };

  let order: (Column | null)[] = DEFAULT_ORDER;
  const header = table[first].map((h) => (Object.keys(COLUMNS) as Column[]).find((c) => (COLUMNS[c] as readonly string[]).includes(norm(h))) ?? null);
  const hasHeader = header.includes("material") && header.includes("quantity");
  if (hasHeader) order = header;

  const byName = new Map<string, ImportKnown>();
  for (const m of MATERIAL_CATALOG) byName.set(m.name.toLowerCase(), m);
  for (const m of known) byName.set(m.name.toLowerCase(), m); // the project's own unit wins

  const rows: ImportRow[] = [];
  const errors: ImportResult["errors"] = [];
  const seen = new Map<string, number>();
  const newUnits = new Map<string, MaterialUnit>();

  for (let i = first + (hasHeader ? 1 : 0); i < table.length; i++) {
    const cells = table[i];
    if (!cells.some(Boolean)) continue;
    const line = i + 1;
    const fail = (message: string) => errors.push({ line, message });
    const get = (c: Column) => { const at = order.indexOf(c); return at < 0 ? "" : (cells[at] ?? ""); };

    const name = get("material").replace(/\s+/g, " ");
    if (!name) { fail("Material name is missing."); continue; }
    if (name.length > 120) { fail("Material name is too long."); continue; }
    const match = byName.get(name.toLowerCase());

    // "1,200.5" and "1,20,000" are fine; "1,5" is unclear, so it is refused.
    const rawQty = get("quantity").replace(/\s/g, "");
    if (!/^(\d+|\d{1,3}(,\d{2,3})*,\d{3})(\.\d+)?$/.test(rawQty)) { fail(`"${name}": quantity must be a number.`); continue; }
    const quantity = Math.round(Number(rawQty.replace(/,/g, "")) * 1000) / 1000;
    if (!(quantity > 0) || quantity > 1_000_000_000) { fail(`"${name}": quantity must be more than 0.`); continue; }

    const rawUnit = get("unit");
    const unit = rawUnit ? parseUnit(rawUnit) : ((match?.unit as MaterialUnit | undefined) ?? null);
    if (!unit) { fail(rawUnit ? `"${name}": unit "${rawUnit}" is not known.` : `"${name}" is a new material, so it needs a unit.`); continue; }
    const fixed = known.find((k) => k.name.toLowerCase() === name.toLowerCase())?.unit ?? newUnits.get(name.toLowerCase());
    if (fixed && fixed !== unit) { fail(`"${name}" is kept in ${fixed} in this project, not ${unit}.`); continue; }
    newUnits.set(name.toLowerCase(), unit);

    const rawStage = get("stage");
    const stage = rawStage ? parseStage(rawStage) : (match?.category ?? null);
    if (!stage) { fail(rawStage ? `"${name}": stage "${rawStage}" is not known.` : `"${name}" is a new material, so it needs a stage.`); continue; }

    const rawFloor = get("floor");
    let floor: ImportFloor | null = null;
    if (rawFloor && !/^(all|whole project|project)$/i.test(rawFloor)) {
      const exact = floors.filter((f) => norm(f.label) === norm(rawFloor));
      const hits = exact.length ? exact : floors.filter((f) => norm(f.name) === norm(rawFloor));
      if (hits.length === 0) { fail(`"${name}": floor "${rawFloor}" is not in this project.`); continue; }
      if (hits.length > 1) { fail(`"${name}": more than one building has "${rawFloor}". Write it as "${hits[0].label}".`); continue; }
      floor = hits[0];
    }

    const key = `${name.toLowerCase()}|${stage}|${floor?.id ?? ""}`;
    if (seen.has(key)) { fail(`"${name}" repeats line ${seen.get(key)} (same stage and floor).`); continue; }
    seen.set(key, line);
    rows.push({ line, name: match?.name ?? name, quantity, unit, stage, floorId: floor?.id ?? null, floorLabel: floor?.label ?? "Whole project", isNew: !match });
  }
  if (rows.length > MAX_IMPORT_ROWS) errors.push({ line: 0, message: `Add at most ${MAX_IMPORT_ROWS} rows at a time.` });
  return { rows, errors };
}
