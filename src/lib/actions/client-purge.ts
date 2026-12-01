"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createServiceRoleClient } from "@/lib/supabase/admin";
import { getActiveActor } from "@/lib/auth/project-access";
import { getErrorMessage, PublicError } from "@/lib/errors/public";
import { logServerError } from "@/lib/errors/server";
import { publicObjectPath } from "@/lib/uploads/verify";
import { STORAGE_BUCKETS, type StorageBucket, type UserRole } from "@/lib/types";

/**
 * Permanent client delete (super admin). Removes every file in storage under
 * the client's projects, the client users' logins, and all database rows
 * (purge_client, migration 060). Cannot be undone.
 */

const CLIENT_ROLES: UserRole[] = ["client", "client_admin", "client_user", "read_only_client", "site_supervisor", "site_engineer", "consultant"];
const BUCKETS = Object.values(STORAGE_BUCKETS) as StorageBucket[];

export type PurgePreview = {
  clientId: string;
  name: string;
  archived: boolean;
  projects: number;
  users: { id: string; email: string; name: string | null }[];
  invoices: number;
  files: number;
  bytes: number;
};

type Result<T> = { ok: true; data: T } | { ok: false; error: string };

async function requireSuperAdmin() {
  const actor = await getActiveActor();
  if (!actor || actor.role !== "super_admin") throw new PublicError("Only a super admin can permanently delete a client.");
  return actor;
}

/** Recursively list every file under a folder in a bucket. */
async function listAll(bucket: string, prefix: string): Promise<{ path: string; size: number }[]> {
  const admin = createServiceRoleClient();
  const out: { path: string; size: number }[] = [];
  const queue = [prefix];
  while (queue.length && out.length < 50_000) {
    const dir = queue.shift()!;
    for (let offset = 0; ; offset += 1000) {
      const { data, error } = await admin.storage.from(bucket).list(dir, { limit: 1000, offset });
      if (error || !data || data.length === 0) break;
      for (const item of data) {
        const full = dir ? `${dir}/${item.name}` : item.name;
        // Folders have no id / metadata; files do.
        if (!item.id && !item.metadata) queue.push(full);
        else out.push({ path: full, size: Number((item.metadata as { size?: number } | null)?.size ?? 0) });
      }
      if (data.length < 1000) break;
    }
  }
  return out;
}

async function clientScope(clientId: string) {
  const admin = createServiceRoleClient();
  const { data: client } = await admin.from("clients").select("*").eq("id", clientId).maybeSingle();
  if (!client) return null;
  const { data: projects } = await admin.from("projects").select("id, cover_image_url").eq("client_id", clientId);
  const projectIds = ((projects ?? []) as { id: string }[]).map((p) => p.id);
  // Cover images and tour thumbnails can live outside the project folders.
  const { data: tours } = projectIds.length
    ? await admin.from("project_tours").select("thumbnail_url").in("project_id", projectIds)
    : { data: [] as { thumbnail_url: string | null }[] };
  const imageUrls = [
    ...((projects ?? []) as { cover_image_url?: string | null }[]).map((p) => p.cover_image_url ?? null),
    ...((tours ?? []) as { thumbnail_url: string | null }[]).map((t) => t.thumbnail_url),
  ].filter((u): u is string => Boolean(u));
  // Client users: linked to the client, or (after an archive unlinked them)
  // client-role users assigned only to this client's projects.
  const { data: linked } = await admin.from("users").select("id, email, full_name, role, avatar_url").eq("client_id", clientId);
  let unlinked: typeof linked = [];
  if (projectIds.length) {
    const { data: assigned } = await admin.from("project_assignments").select("user_id, project_id").in("project_id", projectIds);
    const ids = [...new Set(((assigned ?? []) as { user_id: string }[]).map((a) => a.user_id))];
    if (ids.length) {
      const { data: candidates } = await admin.from("users").select("id, email, full_name, role, avatar_url, client_id").in("id", ids).is("client_id", null);
      const { data: elsewhere } = await admin.from("project_assignments").select("user_id, project_id").in("user_id", ids);
      const busyElsewhere = new Set(((elsewhere ?? []) as { user_id: string; project_id: string }[]).filter((a) => !projectIds.includes(a.project_id)).map((a) => a.user_id));
      unlinked = ((candidates ?? []) as { id: string; email: string; full_name: string | null; role: string; avatar_url: string | null }[]).filter(
        (u) => CLIENT_ROLES.includes(u.role as UserRole) && !busyElsewhere.has(u.id)
      ) as typeof linked;
    }
  }
  const users = [...((linked ?? []) as { id: string; email: string; full_name: string | null; role: string; avatar_url: string | null }[]), ...((unlinked ?? []) as { id: string; email: string; full_name: string | null; role: string; avatar_url: string | null }[])].filter(
    (u, i, all) => all.findIndex((x) => x.id === u.id) === i && CLIENT_ROLES.includes(u.role as UserRole)
  );
  const { count: invoices } = await admin.from("invoices").select("id", { count: "exact", head: true }).eq("client_id", clientId);
  return { client: client as { id: string; name: string; company_name?: string | null; deleted_at?: string | null }, imageUrls, projectIds, users, invoices: invoices ?? 0 };
}

/** Files to remove: every bucket's project folders, covers and avatars. */
async function filesFor(scope: NonNullable<Awaited<ReturnType<typeof clientScope>>>) {
  const files: { bucket: string; path: string; size: number }[] = [];
  for (const bucket of BUCKETS) {
    for (const pid of scope.projectIds) {
      for (const f of await listAll(bucket, pid)) files.push({ bucket, ...f });
    }
  }
  for (const url of scope.imageUrls) {
    const path = publicObjectPath(url, STORAGE_BUCKETS.PROJECT_COVERS);
    if (path && !files.some((f) => f.bucket === STORAGE_BUCKETS.PROJECT_COVERS && f.path === path)) files.push({ bucket: STORAGE_BUCKETS.PROJECT_COVERS, path, size: 0 });
  }
  for (const u of scope.users) {
    const path = u.avatar_url ? publicObjectPath(u.avatar_url, STORAGE_BUCKETS.AVATARS) : null;
    if (path) files.push({ bucket: STORAGE_BUCKETS.AVATARS, path, size: 0 });
    for (const f of await listAll(STORAGE_BUCKETS.AVATARS, u.id)) files.push({ bucket: STORAGE_BUCKETS.AVATARS, ...f });
  }
  return files;
}

export async function getClientPurgePreview(clientId: string): Promise<Result<PurgePreview>> {
  try {
    if (!z.string().uuid().safeParse(clientId).success) return { ok: false, error: "Invalid client." };
    await requireSuperAdmin();
    const scope = await clientScope(clientId);
    if (!scope) return { ok: false, error: "Client not found." };
    const files = await filesFor(scope);
    return {
      ok: true,
      data: {
        clientId,
        name: scope.client.company_name || scope.client.name,
        archived: Boolean(scope.client.deleted_at),
        projects: scope.projectIds.length,
        users: scope.users.map((u) => ({ id: u.id, email: u.email, name: u.full_name })),
        invoices: scope.invoices,
        files: files.length,
        bytes: files.reduce((s, f) => s + f.size, 0),
      },
    };
  } catch (err) {
    logServerError("clientPurge:preview", err);
    return { ok: false, error: getErrorMessage(err, "Could not prepare the delete.") };
  }
}

const purgeSchema = z.object({ clientId: z.string().uuid(), confirmName: z.string().trim().min(1).max(200) }).strict();

export async function permanentlyDeleteClient(input: unknown): Promise<Result<{ projects: number; users: number; files: number }>> {
  const parsed = purgeSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Type the client's name to confirm." };
  try {
    const actor = await requireSuperAdmin();
    const admin = createServiceRoleClient();
    const scope = await clientScope(parsed.data.clientId);
    if (!scope) return { ok: false, error: "Client not found." };
    const name = (scope.client.company_name || scope.client.name).trim();
    if (parsed.data.confirmName.toLowerCase() !== name.toLowerCase()) return { ok: false, error: "The name you typed doesn't match." };
    if (scope.users.some((u) => u.id === actor.userId)) return { ok: false, error: "You can't delete your own account this way." };

    // 1. Files (in batches per bucket).
    const files = await filesFor(scope);
    const byBucket = new Map<string, string[]>();
    for (const f of files) byBucket.set(f.bucket, [...(byBucket.get(f.bucket) ?? []), f.path]);
    for (const [bucket, paths] of byBucket) {
      for (let i = 0; i < paths.length; i += 100) {
        const { error } = await admin.storage.from(bucket).remove(paths.slice(i, i + 100));
        if (error) throw new Error(`Could not delete files in ${bucket}: ${error.message}`);
      }
    }

    // 2. Logins (removes their profile rows too).
    for (const u of scope.users) {
      const { error } = await admin.auth.admin.deleteUser(u.id);
      if (error && !/not found/i.test(error.message)) throw new Error(`Could not delete a login: ${error.message}`);
    }

    // 3. Database rows, in one transaction.
    const { error: purgeError } = await admin.rpc("purge_client" as never, { p_client: scope.client.id, p_actor: actor.userId } as never);
    if (purgeError) {
      if (/purge_client/.test(purgeError.message ?? "")) throw new PublicError("Permanent delete needs database migration 060. Run it in Supabase first.");
      throw purgeError;
    }
    await admin
      .from("data_purges" as never)
      .update({ counts: { projects: scope.projectIds.length, users: scope.users.length, files: files.length, invoices: scope.invoices } } as never)
      .eq("purged_by", actor.userId)
      .gte("purged_at", new Date(Date.now() - 60_000).toISOString());

    revalidatePath("/admin/clients");
    revalidatePath("/admin/projects");
    revalidatePath("/admin");
    return { ok: true, data: { projects: scope.projectIds.length, users: scope.users.length, files: files.length } };
  } catch (err) {
    logServerError("clientPurge:delete", err);
    return { ok: false, error: getErrorMessage(err, "Could not delete the client.") };
  }
}

/** Archived (soft-deleted) clients still holding data, for the permanent delete. */
export async function listArchivedClients(): Promise<Result<{ id: string; name: string; archivedAt: string; projects: number }[]>> {
  try {
    await requireSuperAdmin();
    const admin = createServiceRoleClient();
    const { data } = await admin.from("clients").select("id, name, company_name, deleted_at").not("deleted_at", "is", null).order("deleted_at", { ascending: false });
    const rows = (data ?? []) as { id: string; name: string; company_name: string | null; deleted_at: string }[];
    const out = [];
    for (const r of rows) {
      const { count } = await admin.from("projects").select("id", { count: "exact", head: true }).eq("client_id", r.id);
      out.push({ id: r.id, name: r.company_name || r.name, archivedAt: r.deleted_at, projects: count ?? 0 });
    }
    return { ok: true, data: out };
  } catch (err) {
    return { ok: false, error: getErrorMessage(err, "Could not load archived clients.") };
  }
}
