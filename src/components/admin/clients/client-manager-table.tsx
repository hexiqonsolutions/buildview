"use client";

import { useMemo, useState, useTransition } from "react";
import { useOptionalAdminPortalLens } from "@/components/admin/workspace/admin-portal-lens";
import Link from "next/link";
import {
  Building2,
  Search,
  MoreHorizontal,
  FolderKanban,
  LogIn,
  Ban,
  Trash2,
  Archive,
} from "lucide-react";
import { CreateClientForm } from "@/components/admin/create-client-form";
import { PurgeClientDialog } from "@/components/admin/clients/purge-client-dialog";
import { loginAsClientUser } from "@/lib/actions/impersonate";
import { softDeleteClient, updateClientRecord } from "@/lib/actions/admin";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatRelativeTime } from "@/lib/utils";
import type { Client } from "@/lib/types";
import { getErrorMessage } from "@/lib/errors/public";

type ClientManagerRow = Client & {
  projectCount: number;
  userCount: number;
  storageBytes: number;
  lastLoginAt: string | null;
  primaryUserId: string | null;
};

function formatStorage(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1_048_576) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1_073_741_824) return `${(bytes / 1_048_576).toFixed(1)} MB`;
  return `${(bytes / 1_073_741_824).toFixed(2)} GB`;
}

function ClientRowActions({
  client,
  canLoginAsClient,
  canPurge,
}: {
  client: ClientManagerRow;
  canLoginAsClient: boolean;
  canPurge: boolean;
}) {
  const [purgeOpen, setPurgeOpen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const [isSigningIn, startSignIn] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function toggleSuspend() {
    setError(null);
    startTransition(async () => {
      try {
        await updateClientRecord({
          id: client.id,
          name: client.name,
          company_name: client.company_name,
          email: client.email,
          phone: client.phone,
          address: client.address,
          subscription_status: client.subscription_status,
          is_active: !client.is_active,
        });
      } catch (err) {
        setError(getErrorMessage(err, "Failed to update client"));
      }
    });
  }

  function handleLoginAs() {
    const userId = client.primaryUserId;
    if (!userId) return;
    setError(null);
    startSignIn(async () => {
      const result = await loginAsClientUser(userId);
      if (result?.error) setError(result.error);
    });
  }

  function handleDelete() {
    const label = client.company_name || client.name;
    const confirmed = window.confirm(
      `Archive "${label}"?\n\nThe client and their projects are hidden and their logins are unlinked. Their data stays stored. To remove it for good, use "Delete permanently".`
    );
    if (!confirmed) return;

    setError(null);
    startTransition(async () => {
      try {
        await softDeleteClient(client.id);
      } catch (err) {
        setError(getErrorMessage(err, "Failed to archive client"));
      }
    });
  }

  return (
    <div className="flex flex-col items-end gap-1">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8"
            disabled={isPending || isSigningIn}
          >
            <MoreHorizontal className="h-4 w-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-48">
          <DropdownMenuItem asChild>
            <Link href={`/admin/clients/${client.id}`}>Open Workspace</Link>
          </DropdownMenuItem>
          <DropdownMenuItem asChild>
            <Link href={`/admin/clients/${client.id}?tab=projects`}>
              <FolderKanban className="mr-2 h-4 w-4" />
              Manage Projects
            </Link>
          </DropdownMenuItem>
          {!canLoginAsClient ? null : client.primaryUserId ? (
            <DropdownMenuItem onClick={handleLoginAs} disabled={isPending || isSigningIn}>
              <LogIn className="mr-2 h-4 w-4" />
              Login As Client
            </DropdownMenuItem>
          ) : (
            <DropdownMenuItem disabled className="flex-col items-start gap-0">
              <span className="flex items-center">
                <LogIn className="mr-2 h-4 w-4" />
                Login As Client
              </span>
              <span className="pl-6 text-[11px]">Add an active portal user first</span>
            </DropdownMenuItem>
          )}
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={toggleSuspend} disabled={isPending}>
            <Ban className="mr-2 h-4 w-4" />
            {client.is_active ? "Suspend" : "Reactivate"}
          </DropdownMenuItem>
          <DropdownMenuItem
            onClick={handleDelete}
            disabled={isPending}
            className="text-red-600 focus:text-red-600"
          >
            <Archive className="mr-2 h-4 w-4" />
            Archive
          </DropdownMenuItem>
          {canPurge ? (
            <DropdownMenuItem
              onClick={() => setPurgeOpen(true)}
              disabled={isPending}
              className="text-red-600 focus:text-red-600"
            >
              <Trash2 className="mr-2 h-4 w-4" />
              Delete permanently…
            </DropdownMenuItem>
          ) : null}
        </DropdownMenuContent>
      </DropdownMenu>
      {canPurge ? (
        <PurgeClientDialog
          clientId={purgeOpen ? client.id : null}
          open={purgeOpen}
          onOpenChange={setPurgeOpen}
          onDeleted={setNotice}
        />
      ) : null}
      {notice && (
        <p role="status" className="max-w-[16rem] text-right text-xs text-emerald-700">
          {notice}
        </p>
      )}
      {isSigningIn && <p className="text-right text-xs text-slate-500">Signing in…</p>}
      {error && (
        <p role="alert" className="max-w-[16rem] text-right text-xs text-red-600">
          {error}
        </p>
      )}
    </div>
  );
}

export function ClientManagerTable({
  clients,
  canLoginAsClient = false,
  canPurge = false,
}: {
  clients: ClientManagerRow[];
  /** Super admins only. */
  canLoginAsClient?: boolean;
  /** Super admins only: permanent delete. */
  canPurge?: boolean;
}) {
  const [query, setQuery] = useState("");
  const lens = useOptionalAdminPortalLens()?.lens ?? "all";

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const inLens = clients.filter(
      (c) => lens === "all" || (c.dashboard_type ?? "construction") === lens
    );
    if (!q) return inLens;
    return inLens.filter((c) => {
      const haystack = [
        c.company_name,
        c.name,
        c.email,
        c.phone,
        c.subscription_status,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [clients, query, lens]);

  if (clients.length === 0) {
    return (
      <div className="ops-card flex flex-col items-center px-6 py-16 text-center">
        <Building2 className="mb-3 h-10 w-10 text-slate-300" />
        <p className="font-medium text-slate-900 dark:text-white">No clients yet</p>
        <p className="mt-1 text-sm text-slate-500">Create your first client organization.</p>
        <div className="mt-4">
          <CreateClientForm />
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative max-w-md flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search company, contact, subscription…"
            className="h-10 pl-9"
          />
        </div>
        <p className="text-sm text-slate-500">
          {filtered.length} of {clients.length} clients
        </p>
      </div>

      <div className="ops-card overflow-hidden">
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead className="admin-table-head">Company</TableHead>
                <TableHead className="admin-table-head">Contact</TableHead>
                <TableHead className="admin-table-head">Projects</TableHead>
                <TableHead className="admin-table-head">Users</TableHead>
                <TableHead className="admin-table-head">Storage</TableHead>
                <TableHead className="admin-table-head">Subscription</TableHead>
                <TableHead className="admin-table-head">Last Login</TableHead>
                <TableHead className="admin-table-head">Status</TableHead>
                <TableHead className="admin-table-head text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filtered.map((client) => (
                <TableRow key={client.id} className="group">
                  <TableCell>
                    <Link
                      href={`/admin/clients/${client.id}`}
                      className="flex items-center gap-3"
                    >
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-slate-100 dark:bg-slate-800">
                        {client.logo_url ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={client.logo_url}
                            alt=""
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <span className="text-sm font-bold text-slate-600">
                            {(client.company_name || client.name).charAt(0).toUpperCase()}
                          </span>
                        )}
                      </div>
                      <div className="min-w-0">
                        <p className="truncate font-medium text-slate-900 group-hover:text-brand-accent-dark dark:text-white">
                          {client.company_name || client.name}
                        </p>
                        <p className="truncate text-xs text-slate-500">{client.email}</p>
                      </div>
                    </Link>
                  </TableCell>
                  <TableCell>
                    <p className="text-sm text-slate-700 dark:text-slate-300">{client.name}</p>
                    <p className="text-xs text-slate-500">{client.phone || "—"}</p>
                  </TableCell>
                  <TableCell>
                    <Badge variant="outline">{client.projectCount}</Badge>
                  </TableCell>
                  <TableCell>
                    <Badge variant="outline">{client.userCount}</Badge>
                  </TableCell>
                  <TableCell className="text-sm text-slate-600">
                    {formatStorage(client.storageBytes)}
                  </TableCell>
                  <TableCell>
                    <Badge variant="secondary" className="capitalize">
                      {client.subscription_status}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-sm text-slate-500">
                    {client.lastLoginAt ? formatRelativeTime(client.lastLoginAt) : "—"}
                  </TableCell>
                  <TableCell>
                    <Badge variant={client.is_active ? "outline" : "destructive"}>
                      {client.is_active ? "Active" : "Suspended"}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="flex items-center justify-end gap-1">
                      <Button variant="outline" size="sm" asChild className="hidden lg:inline-flex">
                        <Link href={`/admin/clients/${client.id}`}>Workspace</Link>
                      </Button>
                      <ClientRowActions client={client} canLoginAsClient={canLoginAsClient} canPurge={canPurge} />
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </div>
    </div>
  );
}
