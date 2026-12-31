import { NextResponse } from "next/server";
import { createServiceRoleClient } from "@/lib/supabase/admin";
import { PublicError } from "@/lib/errors/public";
import { logServerError } from "@/lib/errors/server";
import { todayInIndia } from "@/lib/progression/checklist-completion";
import { validate } from "@/lib/validations/parse";
import { MAX_ITEMS, MAX_READ_BYTES, readDrawingsSchema } from "@/lib/validations/material-calculation";
import { access, fail, loadFloors } from "@/lib/materials/server";
import { loadCalculation, loadVersion, storeCalculation } from "@/lib/materials/calculation-store";
import { readDrawings } from "@/lib/materials/read-drawings";
import { STORAGE_BUCKETS } from "@/lib/types";

/** Reads sizes off the chosen drawings and saves them to the calculation. Can take a few minutes. */
export const dynamic = "force-dynamic";
export const maxDuration = 300;

const READS_PER_DAY = 20;

const sameOrigin = (request: Request): boolean => {
  const origin = request.headers.get("origin");
  try {
    return Boolean(origin) && new URL(origin as string).host === (request.headers.get("x-forwarded-host") ?? request.headers.get("host"));
  } catch {
    return false;
  }
};

export async function POST(request: Request) {
  if (!sameOrigin(request)) return NextResponse.json({ ok: false, error: "Not allowed." }, { status: 403 });
  const parsed = validate(readDrawingsSchema, await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ ok: false, error: parsed.error });
  const { projectId, version, fileIds } = parsed.data;

  let claimed: { version: number; userId: string } | null = null;
  try {
    const { userId } = await access(projectId, "record");
    if (!process.env.ANTHROPIC_API_KEY) throw new PublicError("Drawing reading isn't switched on yet. You can type the sizes in.");
    const row = await loadVersion(projectId, version);
    const today = todayInIndia();
    const reads = row.readDay === today ? row.readCount : 0;
    if (reads >= READS_PER_DAY) throw new PublicError(`This project has used its ${READS_PER_DAY} drawing reads for today. Try again tomorrow, or type the sizes in.`);
    const files = row.data.files.filter((f) => fileIds.includes(f.id));
    if (files.length !== new Set(fileIds).size) throw new PublicError("A drawing was removed. Close this and open it again.");
    if (files.reduce((n, f) => n + f.size, 0) > MAX_READ_BYTES) throw new PublicError("These drawings are over 20 MB together. Read fewer at a time.");

    // Claiming the version also stops anyone else editing while it runs.
    claimed = { userId, version: await storeCalculation(projectId, version, userId, row.data, { reading_at: new Date().toISOString(), read_day: today, read_count: reads + 1 }) };

    const bucket = createServiceRoleClient().storage.from(STORAGE_BUCKETS.PROJECT_MEDIA);
    const [floors, ...loaded] = await Promise.all([
      loadFloors(projectId),
      ...files.map(async (f) => {
        const { data, error } = await bucket.download(f.path);
        if (error || !data) throw error ?? new Error("Drawing missing from storage");
        const type = f.path.endsWith(".pdf") ? ("application/pdf" as const) : ("image/jpeg" as const);
        return { id: f.id, name: f.name, type, base64: Buffer.from(await data.arrayBuffer()).toString("base64") };
      }),
    ]);
    const { items, notes } = await readDrawings(loaded, floors);

    // Reading a drawing again replaces the sizes it gave before.
    const kept = row.data.items.filter((i) => !i.fileId || !fileIds.includes(i.fileId));
    const room = Math.max(0, MAX_ITEMS - kept.length);
    if (items.length > room) notes.unshift(`Only the first ${room} sizes were kept, because one calculation holds ${MAX_ITEMS} rows.`);
    const readAt = new Date().toISOString();
    const data = {
      ...row.data,
      files: row.data.files.map((f) => (fileIds.includes(f.id) ? { ...f, readAt } : f)),
      items: [...kept, ...items.slice(0, room)],
      notes,
    };
    await storeCalculation(projectId, claimed.version, claimed.userId, data, { reading_at: null });
    return NextResponse.json({ ok: true, found: Math.min(items.length, room) });
  } catch (err) {
    if (claimed) await release(projectId, claimed);
    return NextResponse.json(fail("calc:read", err, "Could not read the drawings. Try again, or type the sizes in."));
  }
}

async function release(projectId: string, claimed: { version: number; userId: string }) {
  try {
    const row = await loadCalculation(projectId);
    if (row.version === claimed.version) await storeCalculation(projectId, row.version, claimed.userId, row.data, { reading_at: null });
  } catch (err) {
    logServerError("materials:calc:release", err);
  }
}
