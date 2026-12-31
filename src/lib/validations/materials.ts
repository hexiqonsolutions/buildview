import { z } from "zod";
import { MATERIAL_STAGE_KEYS, MATERIAL_UNITS } from "@/lib/materials/catalog";
import { MAX_IMPORT_ROWS } from "@/lib/materials/import";
import { int, isoDate, oneOf, optional, optionalText, optionalUuid, storagePath, text, uuid } from "@/lib/validations/primitives";

const projectId = uuid("Project ID");
const stage = oneOf("Stage", MATERIAL_STAGE_KEYS);

/** Up to 3 decimals; zero allowed where a caller says so. */
const quantity = (min: 0 | 0.001) =>
  z
    .number({ required_error: "Quantity is required", invalid_type_error: "Quantity must be a number" })
    .finite("Quantity must be a number")
    .min(min, min === 0 ? "Quantity cannot be negative" : "Quantity must be more than 0")
    .max(1_000_000_000, "Quantity is too large")
    .refine((v) => Math.abs(v * 1000 - Math.round(v * 1000)) < 1e-3, { message: "Quantity can have at most 3 decimal places" });

/** An existing project material, one from the standard list, or a new one. */
const materialRef = z.union([
  z.object({ materialId: uuid("Material") }).strict(),
  z.object({ catalogKey: text("Material", { max: 60 }), unit: oneOf("Unit", MATERIAL_UNITS) }).strict(),
  z.object({ name: text("Material name", { max: 120 }), unit: oneOf("Unit", MATERIAL_UNITS), category: stage, returnable: z.boolean() }).strict(),
]);
export type MaterialRef = z.infer<typeof materialRef>;

const common = {
  projectId,
  /** Made once per form, so a double tap or retry saves one entry. */
  clientKey: uuid("Form"),
  date: isoDate("Date"),
  note: optionalText("Note", { max: 500 }),
};
const place = { floorId: optionalUuid("Floor"), stage };
const photoPath = optional(storagePath("Photo"));

export const saveEntrySchema = z.discriminatedUnion("kind", [
  z
    .object({
      ...common,
      kind: z.literal("inward"),
      material: materialRef,
      quantity: quantity(0.001),
      supplier: optionalText("Supplier", { max: 120 }),
      vehicleNo: optionalText("Vehicle number", { max: 20 }),
      challanNo: optionalText("Challan number", { max: 60 }),
      person: optionalText("Received by", { max: 120 }),
      photoPath,
    })
    .strict(),
  z.object({ ...common, ...place, kind: z.literal("outward"), materialId: uuid("Material"), quantity: quantity(0.001), person: text("Issued to", { max: 120 }) }).strict(),
  z.object({ ...common, ...place, kind: z.literal("return"), materialId: uuid("Material"), quantity: quantity(0.001), person: optionalText("Returned by", { max: 120 }) }).strict(),
  z.object({ ...common, kind: z.literal("damage"), materialId: uuid("Material"), quantity: quantity(0.001), note: text("Reason", { max: 500 }), photoPath }).strict(),
  z.object({ ...common, kind: z.literal("count"), material: materialRef, quantity: quantity(0) }).strict(),
]);
export type SaveEntryInput = z.input<typeof saveEntrySchema>;

export const cancelEntrySchema = z.object({ projectId, entryId: uuid("Entry"), reason: text("Reason", { min: 3, max: 300 }) }).strict();

export const listEntriesSchema = z
  .object({
    projectId,
    materialId: optionalUuid("Material"),
    kinds: z.array(z.enum(["inward", "outward", "return", "damage", "count"])).max(5),
    offset: int("Offset", { min: 0, max: 1_000_000 }),
  })
  .strict();

export const lowStockSchema = z.object({ projectId, materialId: uuid("Material"), lowStock: optional(quantity(0)) }).strict();

export const savePlansSchema = z
  .object({
    projectId,
    rows: z
      .array(z.object({ material: materialRef, stage, floorId: optionalUuid("Floor"), quantity: quantity(0) }).strict())
      .min(1, "Add at least one row")
      .max(MAX_IMPORT_ROWS, `Add at most ${MAX_IMPORT_ROWS} rows at a time`),
  })
  .strict();
