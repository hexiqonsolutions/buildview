import Link from "next/link";
import { FileText } from "lucide-react";
import { MatterportViewerLazy as MatterportViewer } from "@/components/projects/matterport-viewer-lazy";
import { TimelinePhotoGallery } from "@/components/timeline/timeline-photo-gallery";
import { PdfPreview } from "@/components/projects/pdf-preview";
import { formatDate } from "@/lib/utils";
import type { TimelineEventWithRelations } from "@/lib/types";

interface TimelineEventCardProps {
  event: TimelineEventWithRelations & { projectName?: string };
  showProject?: boolean;
  showMatterportEmbed?: boolean;
}

type ChecklistInfo = {
  done: number;
  started: number;
  checked: number;
  fixing: number;
  undone: number;
  steps?: { done: string[]; started: string[]; checked: string[]; fixing: string[]; undone: string[] };
};

const CHIPS: { key: keyof Omit<ChecklistInfo, "steps">; label: string; tone: string }[] = [
  { key: "done", label: "done", tone: "bg-emerald-50 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-200" },
  { key: "started", label: "started", tone: "bg-sky-50 text-sky-800 dark:bg-sky-950/50 dark:text-sky-200" },
  { key: "checked", label: "checked", tone: "bg-lime-50 text-lime-800 dark:bg-lime-950/50 dark:text-lime-200" },
  { key: "fixing", label: "need fixing", tone: "bg-red-50 text-red-800 dark:bg-red-950/50 dark:text-red-200" },
  { key: "undone", label: "undone", tone: "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300" },
];

const STEP_GROUPS: { key: keyof NonNullable<ChecklistInfo["steps"]>; label: string }[] = [
  { key: "done", label: "Done" },
  { key: "started", label: "Started" },
  { key: "checked", label: "Checked" },
  { key: "fixing", label: "Needs fixing" },
  { key: "undone", label: "Undone" },
];

function formatTime(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit", hour12: true }).format(d);
}

/** One compact row per place and day: counts as chips, step names folded away. */
function ChecklistEventRow({ event, checklist, time }: { event: TimelineEventWithRelations; checklist: ChecklistInfo; time: string | null }) {
  const where = [event.building, event.floor].filter(Boolean).join(" · ") || "Site works";
  const total = STEP_GROUPS.reduce((n, g) => n + (checklist.steps?.[g.key].length ?? 0), 0);
  const photos = event.timeline_photos?.filter((p) => !p.deleted_at) ?? [];
  return (
    <div className="portal-card rounded-xl px-4 py-3">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <p className="min-w-0 text-sm font-semibold text-brand-primary dark:text-white">
          <span className="mr-1.5 text-xs font-medium uppercase tracking-wide text-slate-400">Checklist</span>
          {where}
        </p>
        <span className="shrink-0 text-xs tabular-nums text-slate-400">{time}</span>
      </div>
      <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
        {CHIPS.filter((c) => checklist[c.key] > 0).map((c) => (
          <span key={c.key} className={`rounded-full px-2 py-0.5 text-xs font-medium tabular-nums ${c.tone}`}>
            {checklist[c.key]} {c.label}
          </span>
        ))}
        {event.author_name ? <span className="text-xs text-slate-500 dark:text-slate-400">by {event.author_name}</span> : null}
      </div>
      {total > 0 ? (
        <details className="group mt-2">
          <summary className="cursor-pointer select-none text-xs font-medium text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200">
            <span className="group-open:hidden">Show {total} {total === 1 ? "step" : "steps"}</span>
            <span className="hidden group-open:inline">Hide steps</span>
          </summary>
          <div className="mt-2 grid gap-3 sm:grid-cols-2">
            {STEP_GROUPS.filter((g) => checklist.steps?.[g.key].length).map((g) => (
              <div key={g.key}>
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">{g.label}</p>
                <ul className="mt-1 list-disc space-y-0.5 pl-4 text-xs leading-snug text-slate-600 dark:text-slate-300">
                  {checklist.steps![g.key].map((t, i) => (
                    <li key={`${g.key}-${i}`}>{t}</li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </details>
      ) : null}
      {photos.length > 0 ? (
        <div className="mt-2">
          <TimelinePhotoGallery photos={photos} />
        </div>
      ) : null}
    </div>
  );
}

function formatEventDateTime(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).format(d);
}

export function TimelineEventCard({
  event,
  showProject = false,
  showMatterportEmbed = true,
}: TimelineEventCardProps) {
  const checklist = (event as { checklist?: ChecklistInfo }).checklist;
  if (checklist) return <ChecklistEventRow event={event} checklist={checklist} time={formatTime(event.created_at)} />;
  const eventDateTime = formatEventDateTime(event.created_at);
  const activePhotos =
    event.timeline_photos?.filter((photo) => !photo.deleted_at) ?? [];

  return (
    <div className="portal-card rounded-xl px-4 py-3">
      <div className="mb-2 flex flex-col gap-1 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <h3 className="font-semibold text-brand-primary dark:text-white">
            {event.title}
          </h3>
          {showProject && event.projectName && (
            <p className="mt-1 text-sm text-slate-500">
              <Link
                href={`/dashboard/projects/${event.project_id}`}
                className="hover:text-slate-800 hover:underline dark:hover:text-slate-200"
              >
                {event.projectName}
              </Link>
            </p>
          )}
          {event.author_name ? (
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              by {event.author_name}
            </p>
          ) : null}
          {event.building || event.floor ? (
            <p className="mt-0.5 text-xs text-slate-400">
              {[event.building, event.floor].filter(Boolean).join(" · ")}
            </p>
          ) : null}
        </div>
        <div className="shrink-0 text-right">
          <span className="block text-sm font-medium text-slate-600 dark:text-slate-400">
            {formatDate(event.event_date)}
          </span>
          {eventDateTime ? (
            <span className="mt-0.5 block text-xs tabular-nums text-slate-400">
              {eventDateTime}
            </span>
          ) : null}
        </div>
      </div>

      {event.progress_note && (
        <div className="mb-3">
          <p className="text-xs font-medium uppercase tracking-wide text-slate-400">
            Progress Notes
          </p>
          <p className="mt-1 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
            {event.progress_note}
          </p>
        </div>
      )}

      {showMatterportEmbed && event.tour?.matterport_url && (
        <div className="mb-4">
          <p className="mb-2 text-xs font-medium uppercase tracking-wide text-slate-400">
            Virtual Tour
          </p>
          <MatterportViewer
            url={event.tour.matterport_url}
            title={event.tour.name}
            showToolbar
          />
        </div>
      )}

      {event.report && (
        <div className="mb-4 rounded-lg border border-slate-200 p-3 dark:border-slate-700">
          <div className="mb-2 flex items-center gap-2 text-sm font-medium text-brand-primary dark:text-white">
            <FileText className="h-4 w-4 text-slate-500" />
            Linked Report: {event.report.title}
          </div>
          <PdfPreview
            reportId={event.report.id}
            fileName={event.report.file_name}
            title={event.report.title}
          />
        </div>
      )}

      {activePhotos.length > 0 && (
        <div>
          <p className="mb-1 text-xs font-medium uppercase tracking-wide text-slate-400">
            Photos
          </p>
          <TimelinePhotoGallery photos={activePhotos} />
        </div>
      )}
    </div>
  );
}
