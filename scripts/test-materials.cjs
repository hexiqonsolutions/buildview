/* eslint-disable @typescript-eslint/no-require-imports -- CommonJS test runner script */
/** Unit tests for src/lib/materials. Run: npm run test:materials */
const { test } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const root = path.resolve(__dirname, "..");
const jiti = require(path.join(root, "node_modules/jiti"))(__filename, { alias: { "@": path.join(root, "src") } });
const s = jiti(path.join(root, "src/lib/materials/stock.ts"));
const c = jiti(path.join(root, "src/lib/materials/catalog.ts"));
const im = jiti(path.join(root, "src/lib/materials/import.ts"));

test("catalogue: unique keys and names", () => {
  assert.equal(new Set(c.MATERIAL_CATALOG.map((m) => m.key)).size, c.MATERIAL_CATALOG.length);
  assert.equal(new Set(c.MATERIAL_CATALOG.map((m) => m.name.toLowerCase())).size, c.MATERIAL_CATALOG.length);
  for (const st of c.MATERIAL_STAGE_KEYS) assert.ok(c.MATERIAL_CATALOG.some((m) => m.category === st), st);
});

test("stock = inward + returned - issued - damaged + counted", () => {
  const t = { inward: 110, outward: 104, returned: 4, damaged: 2, counted: -3 };
  assert.equal(s.stockOf(t), 5);
  assert.equal(s.usedOf(t), 100);
  assert.equal(s.stockOf({ ...s.NO_TOTALS, inward: 0.3, outward: 0.1 }), 0.2);
  assert.deepEqual([s.stockState(0, null), s.stockState(5, 5), s.stockState(6, 5), s.stockState(6, null)], ["out", "low", "ok", "ok"]);
});

test("quantities read naturally", () => {
  assert.deepEqual([s.formatQty(1, "bag"), s.formatQty(6, "bag"), s.formatQty(120000, "kg"), s.formatQty(2.5, "sq m")], ["1 bag", "6 bags", "1,20,000 kg", "2.5 sq m"]);
});

test("required: slab example is 8 bags over", () => {
  const r = s.requiredFor([{ stage: "structure", floorId: "f1", quantity: 96 }], [{ stage: "structure", floorId: "f1", used: 104 }], 6);
  assert.equal(r.over, 8);
  assert.equal(r.toOrder, 0);
});

test("required: floor plan first, else whole project; over-use doesn't hide another floor's need", () => {
  const r = s.requiredFor(
    [{ stage: "structure", floorId: "f1", quantity: 100 }, { stage: "structure", floorId: null, quantity: 200 }],
    [{ stage: "structure", floorId: "f1", used: 130 }, { stage: "structure", floorId: "f2", used: 50 }, { stage: "walls", floorId: "f1", used: 7 }],
    20
  );
  assert.deepEqual(r.lines.map((l) => l.used), [130, 50]);
  assert.equal(r.over, 30);
  assert.equal(r.unplannedUse, 7);
  assert.equal(r.used, 187);
  assert.equal(r.toOrder, 130); // 150 still needed - 20 in stock
});

const floors = [{ id: "a1", name: "1st Floor", label: "Tower A · 1st Floor" }, { id: "b1", name: "1st Floor", label: "Tower B · 1st Floor" }, { id: "a2", name: "2nd Floor", label: "Tower A · 2nd Floor" }];

test("import: pasted from Excel with a header in any order", () => {
  const r = im.parseRequired("Item\tFloor\tQty\tUnit\tStage\r\ncement\t2nd floor\t1,200\tBags\tRCC\r\nAAC blocks\t\t875\tNos.\t\r\n", [], floors);
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.rows.map((x) => [x.name, x.quantity, x.unit, x.stage, x.floorId, x.isNew]), [["Cement", 1200, "bag", "structure", "a2", false], ["AAC blocks", 875, "nos", "walls", null, false]]);
});

test("import: no header, CSV quotes, new material", () => {
  const r = im.parseRequired('Cement,96\n"Tiles, blue",10.5,sqm,Flooring,"Tower B · 1st Floor"', [], floors);
  assert.deepEqual(r.errors, []);
  assert.deepEqual([r.rows[1].name, r.rows[1].unit, r.rows[1].floorId, r.rows[1].isNew], ["Tiles, blue", "sq m", "b1", true]);
});

test("import: bad rows are explained, not guessed", () => {
  const known = [{ name: "Cement", unit: "tonne", category: "structure" }];
  const r = im.parseRequired("Cement\t5\tbag\nPrimer\tabc\nPrimer\t0\nXyz\t5\nPrimer\t5\t\t\t1st Floor\nPrimer\t5\t\t\t9th\nTile grout\t1\nTile grout\t1\nPrimer\t1,5\n\t4\nPrimer\t2\tfoo", known, floors);
  assert.deepEqual(r.errors.map((e) => e.line), [1, 2, 3, 4, 5, 6, 8, 9, 10, 11]);
  assert.deepEqual(r.rows.map((x) => x.name), ["Tile grout"]);
});

const k = jiti(path.join(root, "src/lib/materials/calculator.ts"));
const item = (kind, type, x = {}) => ({ id: "1", kind, type, label: "", floorIds: [], count: 1, length: null, width: null, height: null, tileHeight: null, openings: null, fileId: null, source: null, check: false, ...x });
const noWaste = { ...k.DEFAULT_RATES, waste_concrete: 0, waste_steel: 0, waste_walls: 0, waste_tiles: 0, waste_finish: 0 };
const calc = (items, settings = {}, rates = noWaste) => Object.fromEntries(k.calculate(items, rates, { ...k.DEFAULT_SETTINGS, ...settings }).map((r) => [`${r.catalogKey}|${r.stage}|${r.floorId ?? ""}`, r.quantity]));

test("calculator: 100 sq m slab, 120 mm thick", () => {
  const slab = item("concrete", "slab", { length: 10, width: 10, height: 0.12 });
  const q = calc([slab]);
  assert.equal(q["cement|structure|"], 96);
  assert.equal(q["steel_all|structure|"], 960);
  assert.equal(q["river_sand|structure|"], 5.4);
  assert.equal(q["aggregate_20|structure|"], 6.5);
  assert.equal(q["aggregate_10|structure|"], 4.4);
  assert.equal(q["binding_wire|structure|"], 10);
  assert.equal(calc([slab], {}, k.DEFAULT_RATES)["cement|structure|"], 99); // 96 + 3% = 98.88
  assert.deepEqual(calc([slab], { concrete: "rmc", steel: "bars" }), { "rmc|structure|": 12 });
});

test("calculator: every type gives only known materials, in the list's unit", () => {
  for (const kind of k.WORK_KINDS) for (const t of k.WORK[kind].types) {
    const rows = k.calculate([item(kind, t.key, { length: 4, width: kind === "wall" ? 0.15 : 3, height: kind === "concrete" ? 0.5 : 3, tileHeight: 1 })], k.DEFAULT_RATES, { concrete: "site", steel: kind === "bars" ? "bars" : "estimate" });
    assert.ok(rows.length, `${kind} ${t.key}`);
    for (const r of rows) assert.equal(c.catalogMaterial(r.catalogKey)?.unit, r.unit, r.catalogKey);
    if (kind === "concrete") assert.ok(rows.some((r) => r.catalogKey === "steel_all"), t.key);
  }
});

test("calculator: walls deduct openings", () => {
  const q = calc([item("wall", "aac", { length: 10, height: 3, width: 0.2, openings: 5, count: 2 })]);
  assert.equal(q["aac_block|walls|"], 417); // 50 sq m x 8.33
  assert.equal(q["block_adhesive|walls|"], 7);
  assert.deepEqual(calc([item("wall", "aac", { length: 2, height: 2, width: 0.1, openings: 9 })]), {});
});

test("calculator: rooms, dry and tiled", () => {
  const dry = calc([item("room", "floor_tiles", { length: 4, width: 3, height: 3, openings: 2 })]);
  assert.equal(dry["floor_tiles|flooring|"], 12);
  assert.equal(dry["skirting|flooring|"], 14);
  assert.equal(dry["interior_paint|painting|"], 8.9); // (42 - 2 + 12) x 0.17 = 8.84
  const wet = calc([item("room", "antiskid_tiles", { length: 2, width: 1.5, height: 3, tileHeight: 3 })]);
  assert.equal(wet["wall_tiles|flooring|"], 21);
  assert.equal(wet["skirting|flooring|"], undefined);
  assert.equal(wet["interior_paint|painting|"], 0.6); // ceiling only, 3 sq m
});

test("calculator: bar schedule weight, and same size on several floors", () => {
  assert.equal(calc([item("bars", "12", { length: 12, count: 100 })], { steel: "bars" })["steel_12|structure|"], 1067);
  assert.deepEqual(calc([item("bars", "12", { length: 12, count: 100 })]), {}); // not counted twice with the estimate
  const q = calc([item("opening", "window", { count: 3, floorIds: ["a", "b"] })]);
  assert.deepEqual(q, { "window|doors|a": 3, "window|doors|b": 3 });
});

test("calculator: missing and unusual sizes", () => {
  const slab = item("concrete", "slab", { length: 10, width: 10 });
  assert.deepEqual(k.missingFields(slab), ["Thickness or height (m)"]);
  assert.deepEqual(calc([slab]), {});
  assert.deepEqual(k.unusualFields({ ...slab, height: 120 }), ["Thickness or height (m)"]);
  assert.deepEqual(k.unusualFields({ ...slab, height: 0.12 }), []);
});

test("calculator: typed lengths", () => {
  const cases = { "3.5": 3.5, "150mm": 0.15, "15 cm": 0.15, "12'6\"": 3.81, "12'-6\"": 3.81, "10 ft": 3.048, "9\"": 0.229, "4.5 in": 0.114, "12’ 6”": 3.81, "0": 0 };
  for (const [text, m] of Object.entries(cases)) assert.equal(k.parseLength(text), m, text);
  for (const bad of ["", "abc", "3x4", "-2", "3.5 kg"]) assert.equal(k.parseLength(bad), null, bad);
});

test("calculator: converts to the project's unit", () => {
  assert.equal(k.convertQuantity(960, "kg", "tonne"), 0.96);
  assert.equal(k.convertQuantity(2.83168, "cu m", "brass"), 1);
  assert.equal(k.convertQuantity(10, "sq m", "sq ft"), 107.7);
  assert.equal(k.convertQuantity(10, "bag", "kg"), null);
});
