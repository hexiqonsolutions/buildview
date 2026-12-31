import { z } from "zod";
import { DEFAULT_RATES, DEFAULT_SETTINGS, WORK, WORK_KINDS, type CalcSettings, type Rates, type RateKey, type WorkItem } from "@/lib/materials/calculator";
import { fileName, int, uuid } from "@/lib/validations/primitives";

/** Drawings in one calculation, and their total size in one read. */
export const MAX_DRAWINGS = 10;
export const MAX_READ_BYTES = 20 * 1024 * 1024;
export const MAX_ITEMS = 400;

const size = z.number().finite().min(0, "Sizes can't be negative").max(100_000, "A size is too large").nullable();

export const workItemSchema = z
  .object({
    id: uuid("Row"),
    kind: z.enum(WORK_KINDS),
    type: z.string().max(40),
    label: z.string().trim().max(120),
    floorIds: z.array(uuid("Floor")).max(200),
    count: z.number().int("How many must be a whole number").min(0).max(100_000),
    length: size,
    width: size,
    height: size,
    tileHeight: size,
    openings: size,
    fileId: uuid("Drawing").nullable(),
    source: z.string().max(200).nullable(),
    check: z.boolean(),
  })
  .strict()
  .refine((i) => WORK[i.kind].types.some((t) => t.key === i.type), { message: "Choose a type for every row" }) satisfies z.ZodType<WorkItem>;

const ratesSchema = z.object(
  Object.fromEntries(Object.keys(DEFAULT_RATES).map((k) => [k, z.number({ message: "Fill in every rate" }).finite().min(0, "Rates can't be negative").max(k.startsWith("waste_") ? 100 : 10_000, "A rate is too large")])) as Record<RateKey, z.ZodNumber>
);
const settingsSchema = z.object({ concrete: z.enum(["site", "rmc"]), steel: z.enum(["estimate", "bars"]) }) satisfies z.ZodType<CalcSettings>;

/** What people edit. Drawings change only through their own actions. */
export const calculationInputSchema = z
  .object({
    projectId: uuid("Project ID"),
    version: int("Version", { min: 0, max: 1_000_000_000 }),
    items: z.array(workItemSchema).max(MAX_ITEMS, `Use at most ${MAX_ITEMS} rows`),
    rates: ratesSchema,
    settings: settingsSchema,
    /** Materials left out when saving to Required. */
    skip: z.array(z.string().max(60)).max(200),
  })
  .strict();

const versioned = { projectId: uuid("Project ID"), version: int("Version", { min: 0, max: 1_000_000_000 }) };
export const versionedSchema = z.object(versioned).strict();
export const uploadDrawingSchema = z.object({ projectId: uuid("Project ID"), type: z.enum(["application/pdf", "image/jpeg"]) }).strict();
export const addDrawingSchema = z.object({ ...versioned, path: z.string().max(300), name: fileName("File name") }).strict();
export const removeDrawingSchema = z.object({ ...versioned, fileId: uuid("Drawing") }).strict();
export const readDrawingsSchema = z.object({ ...versioned, fileIds: z.array(uuid("Drawing")).min(1).max(MAX_DRAWINGS) }).strict();

export type Drawing = { id: string; name: string; path: string; size: number; readAt: string | null };
export type AppliedRow = { materialId: string; stage: string; floorId: string | null };
export type StoredCalculation = {
  files: Drawing[];
  items: WorkItem[];
  rates: Rates;
  settings: CalcSettings;
  skip: string[];
  /** What the last read could not find or was unsure about. */
  notes: string[];
  /** Rows this calculation put in Required, so the next save can remove old ones. */
  applied: AppliedRow[];
};

/** Fills gaps, e.g. a rate added to the app after the calculation was saved. */
export function toStored(data: unknown): StoredCalculation {
  const d = (data ?? {}) as Partial<StoredCalculation>;
  return {
    files: d.files ?? [],
    items: d.items ?? [],
    rates: { ...DEFAULT_RATES, ...d.rates },
    settings: { ...DEFAULT_SETTINGS, ...d.settings },
    skip: d.skip ?? [],
    notes: d.notes ?? [],
    applied: d.applied ?? [],
  };
}
