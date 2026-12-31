import "server-only";
import { createServiceRoleClient } from "@/lib/supabase/admin";

/** True once migration 068 is applied; the Materials tab stays hidden until then. */
export async function materialsReady(): Promise<boolean> {
  try {
    const { error } = await createServiceRoleClient().from("project_materials" as never).select("id").limit(1);
    return !error;
  } catch {
    return false;
  }
}
