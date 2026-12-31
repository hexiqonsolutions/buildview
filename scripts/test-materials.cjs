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
