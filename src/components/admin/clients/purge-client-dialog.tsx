"use client";

import { useEffect, useState, useTransition } from "react";
import { AlertTriangle, Loader2, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  getClientPurgePreview,
  listArchivedClients,
  permanentlyDeleteClient,
  type PurgePreview,
} from "@/lib/actions/client-purge";
import { formatDate } from "@/lib/utils";

function formatBytes(n: number): string {
  if (n <= 0) return "0 MB";
  if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(1)} MB`;
  return `${(n / 1024 ** 3).toFixed(2)} GB`;
}

/** Super admin: preview, type the name, then delete everything for good. */
export function PurgeClientDialog({
  clientId,
  open,
  onOpenChange,
  onDeleted,
}: {
  clientId: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDeleted?: (message: string) => void;
}) {
  const [preview, setPreview] = useState<PurgePreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [typed, setTyped] = useState("");
  const [deleting, start] = useTransition();

  useEffect(() => {
    if (!open || !clientId) return;
    let cancelled = false;
    setPreview(null);
    setError(null);
    setTyped("");
    getClientPurgePreview(clientId).then((r) => {
      if (cancelled) return;
      if (r.ok) setPreview(r.data);
      else setError(r.error);
    });
    return () => {
      cancelled = true;
    };
  }, [open, clientId]);

  const matches = preview ? typed.trim().toLowerCase() === preview.name.trim().toLowerCase() : false;

  return (
    <Dialog open={open} onOpenChange={(o) => !deleting && onOpenChange(o)}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-red-700 dark:text-red-400">
            <AlertTriangle className="h-5 w-5" aria-hidden /> Delete client permanently
          </DialogTitle>
          <DialogDescription>
            Everything for this client is removed from BuildView&apos;s database and file storage. This can&apos;t be undone.
          </DialogDescription>
        </DialogHeader>

        {!preview ? (
          error ? (
            <p role="alert" className="text-sm text-red-600">{error}</p>
          ) : (
            <div className="flex h-24 items-center justify-center text-sm text-slate-500">
              <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> Counting what will be deleted…
            </div>
          )
        ) : (
          <div className="space-y-4 text-sm">
            <div className="rounded-lg border border-red-200 bg-red-50 p-3 dark:border-red-900 dark:bg-red-950/40">
              <p className="font-semibold text-red-900 dark:text-red-200">{preview.name}</p>
              <ul className="mt-2 grid grid-cols-2 gap-1 text-red-900 dark:text-red-200">
                <li>
                  <span className="font-semibold tabular-nums">{preview.projects}</span> projects and everything in them
                </li>
                <li>
                  <span className="font-semibold tabular-nums">{preview.files}</span> files ({formatBytes(preview.bytes)})
                </li>
                <li>
                  <span className="font-semibold tabular-nums">{preview.users.length}</span> user logins
                </li>
                <li>
                  <span className="font-semibold tabular-nums">{preview.invoices}</span> invoices
                </li>
              </ul>
            </div>
            {preview.users.length > 0 ? (
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">These people will no longer be able to sign in</p>
                <ul className="mt-1 max-h-28 overflow-y-auto text-slate-700 dark:text-slate-300">
                  {preview.users.map((u) => (
                    <li key={u.id}>
                      {u.name ? `${u.name} · ` : ""}
                      {u.email}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
            <p className="text-xs text-slate-500">
              Supabase&apos;s own automatic backups keep a copy until they expire (about 7 days). A record that a client was
              deleted stays, without the name or any personal details.
            </p>
            <label className="grid gap-1">
              <span className="font-medium text-slate-800 dark:text-slate-200">
                Type <strong>{preview.name}</strong> to confirm
              </span>
              <input
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
                autoComplete="off"
                className="h-11 rounded-lg border border-input bg-background px-3 text-base"
                aria-label="Client name"
              />
            </label>
            {error ? <p role="alert" className="text-red-600">{error}</p> : null}
          </div>
        )}

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={deleting}>
            Cancel
          </Button>
          <Button
            type="button"
            className="bg-red-600 text-white hover:bg-red-700"
            disabled={!preview || !matches || deleting}
            onClick={() =>
              start(async () => {
                if (!preview) return;
                setError(null);
                const r = await permanentlyDeleteClient({ clientId: preview.clientId, confirmName: typed });
                if (!r.ok) {
                  setError(r.error);
                  return;
                }
                onOpenChange(false);
                onDeleted?.(`${preview.name} deleted: ${r.data.projects} projects, ${r.data.users} logins, ${r.data.files} files.`);
              })
            }
          >
            {deleting ? <Loader2 className="animate-spin" aria-hidden /> : <Trash2 aria-hidden />}
            {deleting ? "Deleting…" : "Delete permanently"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Archived clients still holding data (super admin). */
export function ArchivedClientsSection() {
  const [rows, setRows] = useState<{ id: string; name: string; archivedAt: string; projects: number }[] | null>(null);
  const [target, setTarget] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const load = () =>
    listArchivedClients().then((r) => {
      if (r.ok) setRows(r.data);
    });
  useEffect(() => {
    void load();
  }, []);

  if (!rows || rows.length === 0) return message ? <p role="status" className="text-sm text-emerald-700">{message}</p> : null;
  return (
    <section aria-labelledby="archived-clients" className="space-y-2 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
      <h2 id="archived-clients" className="text-sm font-semibold text-slate-900 dark:text-white">Archived clients</h2>
      <p className="text-xs text-slate-500">Hidden from BuildView but their data is still stored. Delete permanently to remove it.</p>
      <ul className="divide-y divide-slate-100 dark:divide-slate-800">
        {rows.map((r) => (
          <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
            <span>
              <span className="font-medium text-slate-900 dark:text-white">{r.name}</span>
              <span className="ml-2 text-xs text-slate-500">
                archived {formatDate(r.archivedAt)} · {r.projects} projects
              </span>
            </span>
            <Button type="button" size="sm" variant="outline" className="border-red-200 text-red-700 hover:bg-red-50" onClick={() => setTarget(r.id)}>
              <Trash2 aria-hidden /> Delete permanently
            </Button>
          </li>
        ))}
      </ul>
      {message ? <p role="status" className="text-sm text-emerald-700">{message}</p> : null}
      <PurgeClientDialog
        clientId={target}
        open={Boolean(target)}
        onOpenChange={(o) => !o && setTarget(null)}
        onDeleted={(m) => {
          setMessage(m);
          void load();
        }}
      />
    </section>
  );
}
