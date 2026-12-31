import "server-only";
import { createServiceRoleClient } from "@/lib/supabase/admin";
import { PublicError } from "@/lib/errors/public";
import { toStored, type StoredCalculation } from "@/lib/validations/material-calculation";

/** Reads and writes the one calculation a project has (migration 069). */

export type CalculationRow = { version: number; data: StoredCalculation; readingAt: string | null; readDay: string | null; readCount: number };

export const CHANGED = "Someone else changed this calculation. Close it and open it again to see the latest.";
/** A read that stopped without finishing no longer blocks after this long. */
const STUCK_AFTER_MS = 6 * 60_000;
export const isReading = (row: Pick<CalculationRow, "readingAt">): boolean => row.readingAt != null && Date.now() - Date.parse(row.readingAt) < STUCK_AFTER_MS;

const table = () => createServiceRoleClient().from("material_calculations" as never);

export async function loadCalculation(projectId: string): Promise<CalculationRow> {
  const { data, error } = await table().select("version, data, reading_at, read_day, read_count").eq("project_id", projectId).maybeSingle();
  if (error) throw error;
  const row = data as unknown as { version: number; data: unknown; reading_at: string | null; read_day: string | null; read_count: number } | null;
  return { version: row?.version ?? 0, data: toStored(row?.data), readingAt: row?.reading_at ?? null, readDay: row?.read_day ?? null, readCount: row?.read_count ?? 0 };
}

/** For changes: the row, if it is still the version on screen and no drawings are being read. */
export async function loadVersion(projectId: string, version: number): Promise<CalculationRow> {
  const row = await loadCalculation(projectId);
  if (isReading(row)) throw new PublicError("The drawings are being read. Please wait a few minutes.");
  if (row.version !== version) throw new PublicError(CHANGED);
  return row;
}

/** Saves only if nobody else saved since `version`. Returns the new version. */
export async function storeCalculation(
  projectId: string,
  version: number,
  userId: string,
  data: StoredCalculation,
  extra: { reading_at?: string | null; read_day?: string; read_count?: number } = {}
): Promise<number> {
  const values = { data, version: version + 1, updated_by: userId, updated_at: new Date().toISOString(), ...extra };
  if (version === 0) {
    const { error } = await table().insert({ project_id: projectId, ...values } as never);
    if (error?.code === "23505") throw new PublicError(CHANGED);
    if (error) throw error;
    return 1;
  }
  const { data: saved, error } = await table().update(values as never).eq("project_id", projectId).eq("version", version).select("version");
  if (error) throw error;
  if (!saved?.length) throw new PublicError(CHANGED);
  return version + 1;
}
