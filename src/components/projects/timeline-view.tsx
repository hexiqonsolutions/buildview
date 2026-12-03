import { Calendar } from "lucide-react";
import { EmptyState } from "@/components/dashboard/empty-state";
import { TimelineEventCard } from "@/components/timeline/timeline-event-card";
import type { TimelineEventWithRelations } from "@/lib/types";

const dayLabel = (ymd: string) => {
  const d = new Date(`${ymd.slice(0, 10)}T12:00:00+05:30`);
  if (Number.isNaN(d.getTime())) return ymd;
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  const yesterday = new Date(Date.now() - 86_400_000).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  const full = new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", weekday: "short", day: "numeric", month: "short", year: "numeric" }).format(d);
  return ymd.slice(0, 10) === today ? `Today · ${full}` : ymd.slice(0, 10) === yesterday ? `Yesterday · ${full}` : full;
};

/** Newest first: by day, then by time within the day. One heading per day. */
export function TimelineView({
  events,
  showProject = false,
}: {
  events: TimelineEventWithRelations[];
  showProject?: boolean;
}) {
  const sortedEvents = [...events].sort(
    (a, b) =>
      b.event_date.slice(0, 10).localeCompare(a.event_date.slice(0, 10)) ||
      (b.created_at ?? "").localeCompare(a.created_at ?? "") ||
      a.sort_order - b.sort_order
  );

  if (sortedEvents.length === 0) {
    return (
      <EmptyState
        icon={Calendar}
        title="No timeline events yet."
        description="Progress milestones, photos, and notes will appear here as the project advances."
      />
    );
  }

  const days: { day: string; events: TimelineEventWithRelations[] }[] = [];
  for (const e of sortedEvents) {
    const day = e.event_date.slice(0, 10);
    const last = days[days.length - 1];
    if (last && last.day === day) last.events.push(e);
    else days.push({ day, events: [e] });
  }

  return (
    <div className="space-y-6">
      {days.map(({ day, events: dayEvents }) => (
        <section key={day} aria-label={dayLabel(day)}>
          <h3 className="mb-2 flex items-baseline gap-2 text-sm font-semibold text-slate-800 dark:text-slate-100">
            {dayLabel(day)}
            <span className="text-xs font-normal text-slate-400">
              {dayEvents.length} {dayEvents.length === 1 ? "update" : "updates"}
            </span>
          </h3>
          <ol className="relative space-y-2 border-l-2 border-slate-200 pl-4 dark:border-slate-700">
            {dayEvents.map((event) => (
              <li key={event.id} className="relative">
                <span
                  aria-hidden
                  className="absolute -left-[23px] top-4 h-3 w-3 rounded-full border-2 border-white bg-slate-700 dark:border-slate-900 dark:bg-slate-300"
                />
                <TimelineEventCard event={event} showProject={showProject} showMatterportEmbed />
              </li>
            ))}
          </ol>
        </section>
      ))}
    </div>
  );
}
