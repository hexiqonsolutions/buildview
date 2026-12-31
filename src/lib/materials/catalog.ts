/**
 * Work stages and the standard material list for Construction Intelligence.
 * Stages follow the checklist phases (src/lib/progression/library-v2.ts).
 * A material is copied into a project the first time it is used there; its unit
 * can be changed at that moment, then stays fixed so stock always adds up.
 */

export const MATERIAL_STAGES = [
  { key: "structure", label: "Structure" },
  { key: "walls", label: "Walls" },
  { key: "electrical", label: "Electrical" },
  { key: "plumbing", label: "Plumbing" },
  { key: "services", label: "AC, fire, gas & CCTV" },
  { key: "plaster", label: "Plaster & ceilings" },
  { key: "waterproofing", label: "Waterproofing" },
  { key: "flooring", label: "Flooring & tiling" },
  { key: "doors", label: "Doors & windows" },
  { key: "painting", label: "Painting" },
  { key: "outside", label: "Outside" },
  { key: "site", label: "Site & general" },
] as const;

export type MaterialStage = (typeof MATERIAL_STAGES)[number]["key"];
export const MATERIAL_STAGE_KEYS = MATERIAL_STAGES.map((s) => s.key) as [MaterialStage, ...MaterialStage[]];
export const STAGE_LABELS = Object.fromEntries(MATERIAL_STAGES.map((s) => [s.key, s.label])) as Record<MaterialStage, string>;

export const MATERIAL_UNITS = [
  "bag", "kg", "tonne", "cu m", "cu ft", "brass", "nos", "sq m", "sq ft", "m", "ft", "litre", "roll", "coil", "box", "set", "bundle",
] as const;
export type MaterialUnit = (typeof MATERIAL_UNITS)[number];

export type CatalogMaterial = {
  key: string;
  name: string;
  category: MaterialStage;
  unit: MaterialUnit;
  /** Comes back after use, so it is issued and returned, not used up. */
  returnable?: true;
};

const group = (category: MaterialStage, rows: [key: string, name: string, unit: MaterialUnit, returnable?: true][]): CatalogMaterial[] =>
  rows.map(([key, name, unit, returnable]) => ({ key, name, category, unit, ...(returnable ? { returnable } : {}) }));

export const MATERIAL_CATALOG: readonly CatalogMaterial[] = [
  ...group("structure", [
    ["cement", "Cement", "bag"],
    ["river_sand", "Sand (concrete)", "cu m"],
    ["aggregate_20", "Aggregate 20 mm", "cu m"],
    ["aggregate_10", "Aggregate 10 mm", "cu m"],
    ["rmc", "Ready-mix concrete", "cu m"],
    ["steel_all", "Steel bars (all sizes)", "kg"],
    ["steel_8", "Steel bar 8 mm", "kg"],
    ["steel_10", "Steel bar 10 mm", "kg"],
    ["steel_12", "Steel bar 12 mm", "kg"],
    ["steel_16", "Steel bar 16 mm", "kg"],
    ["steel_20", "Steel bar 20 mm", "kg"],
    ["steel_25", "Steel bar 25 mm", "kg"],
    ["steel_32", "Steel bar 32 mm", "kg"],
    ["binding_wire", "Binding wire", "kg"],
    ["cover_blocks", "Cover blocks", "nos"],
    ["admixture", "Concrete admixture", "litre"],
    ["curing_compound", "Curing compound", "litre"],
    ["shuttering_ply", "Shuttering plywood", "nos", true],
    ["shuttering_plate", "Steel shuttering plates", "nos", true],
    ["aluminium_formwork", "Aluminium formwork panels", "sq m", true],
    ["props", "Props / jacks", "nos", true],
    ["scaffolding_pipe", "Scaffolding pipes", "nos", true],
    ["scaffolding_clamp", "Scaffolding clamps", "nos", true],
    ["shuttering_oil", "Shuttering oil", "litre"],
  ]),
  ...group("walls", [
    ["aac_block", "AAC blocks", "nos"],
    ["concrete_block", "Concrete blocks", "nos"],
    ["red_brick", "Red bricks", "nos"],
    ["block_adhesive", "Block adhesive", "bag"],
    ["lintel", "Precast lintels", "nos"],
  ]),
  ...group("electrical", [
    ["conduit_20", "PVC conduit 20 mm", "m"],
    ["conduit_25", "PVC conduit 25 mm", "m"],
    ["conduit_fittings", "Conduit bends & fittings", "nos"],
    ["junction_box", "Junction / fan boxes", "nos"],
    ["switch_box", "Switch boxes", "nos"],
    ["wire_1_5", "Wire 1.5 sq mm", "coil"],
    ["wire_2_5", "Wire 2.5 sq mm", "coil"],
    ["wire_4", "Wire 4 sq mm", "coil"],
    ["wire_6", "Wire 6 sq mm", "coil"],
    ["main_cable", "Main cable", "m"],
    ["switches", "Switches & sockets", "nos"],
    ["db_box", "Distribution boards", "nos"],
    ["mcb", "MCB / RCCB", "nos"],
    ["light_fittings", "Light fittings", "nos"],
    ["fans", "Fans", "nos"],
    ["earthing", "Earthing sets", "set"],
  ]),
  ...group("plumbing", [
    ["cpvc_pipe", "CPVC pipe", "m"],
    ["ppr_pipe", "PPR pipe", "m"],
    ["upvc_pipe", "UPVC water pipe", "m"],
    ["swr_75", "Drainage pipe 75 mm", "m"],
    ["swr_110", "Drainage pipe 110 mm", "m"],
    ["pipe_fittings", "Pipe fittings", "nos"],
    ["valves", "Valves", "nos"],
    ["floor_trap", "Floor traps", "nos"],
    ["wc", "WC", "nos"],
    ["washbasin", "Washbasins", "nos"],
    ["taps", "Taps & mixers", "nos"],
    ["showers", "Showers", "nos"],
    ["kitchen_sink", "Kitchen sinks", "nos"],
    ["water_tank", "Water tanks", "nos"],
  ]),
  ...group("services", [
    ["ac_copper", "AC copper pipe", "m"],
    ["ac_drain", "AC drain pipe", "m"],
    ["ac_units", "AC units", "nos"],
    ["fire_pipe", "Fire line pipe", "m"],
    ["sprinklers", "Sprinklers", "nos"],
    ["detectors", "Smoke / heat detectors", "nos"],
    ["gas_pipe", "Gas pipe", "m"],
    ["data_cable", "Data / CCTV cable", "m"],
    ["cctv", "CCTV cameras", "nos"],
    ["intercom", "Intercom / video door phones", "nos"],
  ]),
  ...group("plaster", [
    ["plaster_sand", "Sand (plaster)", "cu m"],
    ["ready_plaster", "Ready-mix plaster", "bag"],
    ["gypsum_plaster", "Gypsum plaster", "bag"],
    ["chicken_mesh", "Chicken / fibre mesh", "roll"],
    ["bonding_agent", "Bonding agent", "litre"],
    ["gypsum_board", "Gypsum boards", "nos"],
    ["ceiling_channel", "False ceiling channels", "nos"],
  ]),
  ...group("waterproofing", [
    ["wp_coating", "Waterproofing coating", "kg"],
    ["wp_liquid", "Waterproofing liquid", "litre"],
    ["wp_membrane", "Waterproofing membrane", "sq m"],
    ["fibre_mesh", "Fibre mesh for corners", "m"],
    ["brick_bat", "Brick bats", "cu m"],
    ["sealant", "Sealant", "nos"],
  ]),
  ...group("flooring", [
    ["floor_tiles", "Floor tiles", "sq m"],
    ["wall_tiles", "Wall / dado tiles", "sq m"],
    ["antiskid_tiles", "Anti-skid tiles", "sq m"],
    ["marble", "Marble", "sq m"],
    ["granite", "Granite", "sq m"],
    ["wood_floor", "Wooden flooring", "sq m"],
    ["skirting", "Skirting", "m"],
    ["tile_adhesive", "Tile adhesive", "bag"],
    ["grout", "Tile grout", "kg"],
  ]),
  ...group("doors", [
    ["door_frame", "Door frames", "nos"],
    ["door_shutter", "Door shutters", "nos"],
    ["door_hardware", "Door hardware & locks", "set"],
    ["window", "Windows", "nos"],
    ["glass", "Glass", "sq m"],
    ["ms_grill", "MS grills", "kg"],
    ["railing", "Railings", "m"],
  ]),
  ...group("painting", [
    ["putty", "Wall putty", "bag"],
    ["primer", "Primer", "litre"],
    ["interior_paint", "Interior paint", "litre"],
    ["enamel", "Enamel paint", "litre"],
    ["sandpaper", "Sandpaper", "nos"],
  ]),
  ...group("outside", [
    ["exterior_paint", "Exterior paint", "litre"],
    ["exterior_primer", "Exterior primer", "litre"],
    ["texture", "Texture coating", "kg"],
    ["gp2", "GP2 coat", "bag"],
    ["cladding", "Cladding", "sq m"],
    ["glazing", "Façade glazing", "sq m"],
  ]),
  ...group("site", [
    ["paver", "Paver blocks", "sq m"],
    ["kerb", "Kerb stones", "nos"],
    ["manhole_cover", "Manhole covers", "nos"],
    ["hume_pipe", "Hume pipes", "nos"],
    ["safety_net", "Safety nets", "sq m", true],
    ["diesel", "Diesel", "litre"],
  ]),
];

const BY_KEY = new Map(MATERIAL_CATALOG.map((m) => [m.key, m]));
export function catalogMaterial(key: string): CatalogMaterial | undefined {
  return BY_KEY.get(key);
}
